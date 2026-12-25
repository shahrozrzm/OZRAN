import { z } from "zod";
import { ok, parseJson, route, Errors, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { withUserLock } from "@/lib/server/user-lock";
import { requireActiveUser, requireUser } from "@/lib/server/session";
import { hasStaffAccess } from "@/lib/server/second-factor";
import { audit } from "@/lib/server/audit";
import { readMultisig } from "@/lib/server/vaults";
import { pdas } from "@/lib/solana/squads";
import { PublicKey } from "@solana/web3.js";
import { zAddress, zNetwork, zText } from "@/lib/server/validators";

/** Vaults the user created or is a member of (via a linked wallet). */
export const GET = route(async () => {
  const { user } = await requireUser();
  const wallets = (await db.wallet.findMany({ where: { userId: user.id }, select: { address: true } })).map((w) => w.address);
  const vaults = await db.vault.findMany({
    where: { OR: [{ createdById: user.id }, { members: { some: { address: { in: wallets } } } }] },
    include: { members: true, _count: { select: { transactions: true } } },
    orderBy: { createdAt: "desc" },
  });
  return ok(serialize({ vaults }));
});

/**
 * Register a vault. A Squads vault is stored only after its multisig account is read from chain
 * and one of the user's wallets is verified as a member. Watch-only vaults are labeled as such.
 */
export const POST = route(async (req) => {
  const { user } = await requireActiveUser();
  const b = await parseJson(req, z.object({
    network: zNetwork, name: zText(64).pipe(z.string().min(1)), kind: z.enum(["PERSONAL", "PROJECT", "COMMUNITY", "ADMINISTRATIVE"]),
    custody: z.enum(["SQUADS_V4", "WATCH_ONLY"]), multisig: zAddress.optional(), address: zAddress.optional(),
  }));
  if (b.kind === "ADMINISTRATIVE") {
    if (!(await hasStaffAccess(await requireUser(), "admin.settings.manage"))) throw Errors.forbidden("Only administrators can register administrative vaults");
  }
  const assertRoom = async (c: Pick<typeof db, "vault">) => {
    if ((await c.vault.count({ where: { createdById: user.id } })) >= 25) throw Errors.badRequest("Vault limit reached (25)");
  };
  await assertRoom(db); // before the chain is read

  if (b.custody === "WATCH_ONLY") {
    if (!b.address) throw Errors.badRequest("Address required");
    if (await db.vault.findUnique({ where: { address_network: { address: b.address, network: b.network } } })) throw Errors.conflict("This address is already registered");
    const data = { name: b.name, kind: b.kind, custody: "WATCH_ONLY" as const, network: b.network, address: b.address, createdById: user.id };
    const v = await withUserLock(user.id, async (tx) => { await assertRoom(tx); return tx.vault.create({ data }); });
    await audit({ action: "vault.watch_added", category: "user", actorId: user.id, targetType: "Vault", targetId: v.id });
    return ok({ vault: serialize(v) }, { status: 201 });
  }
  if (!b.multisig) throw Errors.badRequest("Multisig address required");
  let ms = await readMultisig(b.network, b.multisig);
  for (let i = 0; !ms && i < 4; i++) { await new Promise((r) => setTimeout(r, 2000)); ms = await readMultisig(b.network, b.multisig); }
  if (!ms) throw Errors.badRequest("No Squads v4 multisig found at this address on this network");
  const wallets = await db.wallet.findMany({ where: { userId: user.id } });
  if (!ms.members.some((m) => wallets.some((w) => w.address === m.key))) throw Errors.forbidden("None of your linked wallets is a member of this multisig");
  const vaultPda = pdas(new PublicKey(b.multisig)).vault.toBase58();
  const exists = await db.vault.findUnique({ where: { address_network: { address: vaultPda, network: b.network } } });
  // A watch-only entry (anyone can add one, unverified) must not block the multisig's own members from registering
  // it: the verified Squads registration replaces it. A Squads registration already there is a real conflict.
  if (exists && exists.custody !== "WATCH_ONLY") throw Errors.conflict("This vault is already registered");
  const owners = new Map(wallets.map((w) => [w.address, w.userId]));
  const v = await withUserLock(user.id, async (tx) => {
    await assertRoom(tx);
    if (exists) await tx.vault.deleteMany({ where: { id: exists.id, custody: "WATCH_ONLY" } });
    return tx.vault.create({
      data: {
        name: b.name, kind: b.kind, custody: "SQUADS_V4", network: b.network, multisig: b.multisig, address: vaultPda, threshold: ms.threshold, createdById: user.id, verifiedAt: new Date(),
        members: { create: ms.members.map((m) => ({ address: m.key, userId: owners.get(m.key) ?? null, canPropose: !!(m.mask & 1), canVote: !!(m.mask & 2), canExecute: !!(m.mask & 4) })) },
      },
    });
  });
  if (exists) await audit({ action: "vault.watch_replaced", category: "user", actorId: user.id, targetType: "Vault", targetId: exists.id, meta: { address: vaultPda, network: b.network, watcher: exists.createdById } });
  await audit({ action: "vault.registered", category: "user", actorId: user.id, targetType: "Vault", targetId: v.id, meta: { multisig: b.multisig, network: b.network } });
  return ok({ vault: serialize(v) }, { status: 201 });
});
