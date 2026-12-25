/**
 * CR-10: deleting an account removes everything that is the person's own, keeps what is public or a payment record
 * without a link to the person, and does not touch anyone else. Real PostgreSQL; only the session is mocked.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";

const who = vi.hoisted(() => ({ id: "", signedOut: 0 }));
vi.mock("@/lib/server/session", () => ({
  requireUser: vi.fn(async () => ({ user: { id: who.id, status: "ACTIVE" }, permissions: [] })),
  destroyCurrentSession: vi.fn(async () => { who.signedOut++; }),
}));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("account deletion", async () => {
  const { db } = await import("@/lib/server/db");
  const { DETACHED, REMOVED, sweepDeletedAccounts } = await import("@/lib/server/account-deletion");
  const { DELETE } = await import("@/app/api/me/route");
  const { loadVaultFor } = await import("@/lib/server/vaults");
  const tag = `del${Date.now()}`;
  const k = () => Keypair.generate().publicKey.toBase58();
  const users: string[] = [], tokens: string[] = [], metas: string[] = [], receipts: string[] = [], txs: string[] = [], curves: string[] = [], reports: string[] = [];
  afterAll(async () => {
    await db.bondingCurve.deleteMany({ where: { id: { in: curves } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.token.deleteMany({ where: { id: { in: tokens } } });
    await db.tokenMetadata.deleteMany({ where: { id: { in: metas } } });
    await db.feeReceipt.deleteMany({ where: { id: { in: receipts } } });
    await db.transaction.deleteMany({ where: { id: { in: txs } } });
    await db.contentReport.deleteMany({ where: { id: { in: reports } } });
  });

  const count = async ([table, column]: readonly [string, string], id: string) =>
    (await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${table}" WHERE "${column}" = $1`, id))[0].n;
  const project = (ownerId: string, status: "DRAFT" | "APPROVED" | "REJECTED", extra: object = {}) =>
    db.project.create({ data: { slug: `${tag}-${k().slice(0, 8)}`, ownerId, name: "P", tokenName: "P", tokenSymbol: "P", description: "d", status, ...extra } });
  const launch = (saleAccount: string | null) => ({ launches: { create: { model: "FIXED_PRICE" as const, acceptedMint: k(), hardCap: "1", minContribution: "1", maxContribution: "1", tokenAllocation: "1", startsAt: new Date(), endsAt: new Date(), saleAccount } } });

  /** An account with something in every table that can point to one. */
  async function fullAccount(n: number) {
    const wallet = k();
    const soon = new Date(Date.now() + 3_600_000);
    const u = await db.user.create({ data: {
      email: `${tag}-${n}@example.com`, emailVerified: new Date(), username: `${tag}_${n}`, lastLoginAt: new Date(),
      profile: { create: { displayName: "Name", bio: "Bio" } }, settings: { create: {} },
      wallets: { create: { address: wallet, verifiedAt: new Date() } },
      accounts: { create: { provider: "google", providerAccountId: `${tag}-${n}`, email: `${tag}-${n}@example.com` } },
      sessions: { create: { tokenHash: `${tag}-${n}`, method: "wallet", ipAddress: "192.0.2.1", expiresAt: soon, secondFactorPass: { create: { at: new Date() } } } },
      loginEvents: { create: { method: "wallet", success: true, ipAddress: "192.0.2.1" } },
      notifications: { create: { type: "TX_CONFIRMED", title: "t", body: "b" } },
      watchlists: { create: { name: "Favorites", items: { create: { assetId: k() } } } },
      watchedWallets: { create: { address: k(), label: "w", notify: true } },
      priceAlerts: { create: { assetId: k(), symbol: "SOL", direction: "above", targetUsd: 1, basePrice: 1 } },
      pushSubscriptions: { create: { endpoint: `https://push.example/${tag}/${n}`, p256dh: "p", auth: "a" } },
      copyFollows: { create: { address: k(), label: "l" } },
      copyAutomations: { create: { network: "devnet", kind: "VAULT", ownerWallet: wallet, swigAddress: k(), walletAddress: k(), executor: k(), dailyCapLamports: 1n, maxTradeLamports: 1n, enabled: true, executions: { create: { leader: k(), signalSignature: k(), mint: k() } } } },
      trades: { create: { network: "devnet", wallet, signature: `${tag}-sw-${n}`, inputMint: k(), outputMint: k(), inAmount: "1", outAmount: "1" } },
      apiKeys: { create: { name: "k", prefix: "p", keyHash: `${tag}-${n}` } },
      webhookEndpoints: { create: { url: "https://hooks.example/x", events: ["token.created"], deliveries: { create: { eventId: `${tag}-${n}`, event: "token.created", payload: {}, nextAttemptAt: new Date(Date.now() + 3_600_000) } } } }, // not due: the webhook test sends what is
      referralCode: { create: { code: `${n}${k().slice(0, 12)}` } },
      supportTickets: { create: { subject: "Help", category: "other", messages: { create: { body: "please help" } } } },
      secondFactor: { create: { secret: "s", recovery: [] } },
    } });
    users.push(u.id);
    await db.walletSignature.create({ data: { address: wallet, nonce: `${tag}-${n}`, message: "m", purpose: "login", expiresAt: soon } });
    // A paid token: creation, description, token, receipt and transaction.
    const meta = await db.tokenMetadata.create({ data: { name: "T", symbol: "T" } }); metas.push(meta.id);
    const token = await db.token.create({ data: { mint: k(), network: "devnet", program: "SPL_TOKEN", decimals: 6, name: "T", symbol: "T", creatorId: u.id, creatorWallet: wallet, createSignature: `${tag}-tc-${n}`, verifiedAt: new Date(), metadata: { connect: { id: meta.id } } } }); tokens.push(token.id);
    const creation = await db.tokenCreation.create({ data: { userId: u.id, network: "devnet", program: "SPL_TOKEN", wallet, mint: token.mint, decimals: 6, totalSupply: "1", initialMint: "1", feeLamports: 50_000_000n, metadataId: meta.id, status: "CONFIRMED", signature: `${tag}-tc-${n}`, tokenId: token.id } });
    const receipt = await db.feeReceipt.create({ data: { feeKey: "token_creation", network: "devnet", userId: u.id, payerWallet: wallet, treasury: k(), lamports: 50_000_000n, signature: `${tag}-tc-${n}`, paidAt: new Date(), description: "d", creationId: creation.id } }); receipts.push(receipt.id);
    const tx = await db.transaction.create({ data: { userId: u.id, network: "devnet", signature: `${tag}-tc-${n}`, kind: "token_create", status: "CONFIRMED", wallet } }); txs.push(tx.id);
    const report = await db.contentReport.create({ data: { targetType: "token", targetId: k(), network: "devnet", reason: "scam", reporterId: u.id } }); reports.push(report.id);
    return { id: u.id, wallet, token, creation, receipt, tx };
  }
  const vault = (createdById: string, custody: "WATCH_ONLY" | "SQUADS_V4", members: { address: string; userId: string | null }[]) => db.vault.create({ data: {
    name: "V", kind: "PROJECT", custody, network: "devnet", address: k(), multisig: k(), createdById, members: { create: members },
    transactions: { create: { transactionIndex: 1n, proposerId: createdById, kind: "sol_transfer", recipient: k(), amount: "1", approvals: { create: members.map((m) => ({ member: m.address, userId: m.userId, decision: "approve" })) } } },
  } });
  const remove = (confirm: string) => DELETE(new NextRequest("http://localhost/api/me", { method: "DELETE", body: JSON.stringify({ confirm }), headers: { "content-type": "application/json" } }), { params: Promise.resolve({}) } as never);

  it("removes what is personal, detaches what is public, keeps what others need, and leaves other accounts alone", async () => {
    const a = await fullAccount(1), b = await fullAccount(2);
    await db.referral.create({ data: { referrerId: a.id, referredId: b.id, code: "x" } });
    const invited = await db.user.create({ data: {} }); users.push(invited.id);
    await db.referral.create({ data: { referrerId: invited.id, referredId: a.id, code: "y" } });

    const draft = await project(a.id, "DRAFT", launch(null)), rejected = await project(a.id, "REJECTED"), listed = await project(a.id, "APPROVED");
    const withSale = await project(a.id, "REJECTED", launch(k()));
    const withCurve = await project(a.id, "DRAFT");
    curves.push((await db.bondingCurve.create({ data: {
      address: k(), network: "devnet", mint: k(), creator: a.wallet, platformTreasury: k(), projectId: withCurve.id, virtualSol: "1", virtualToken: "1", vs: "1", vt: "1", realSol: "1", realToken: "1", curveSupply: "1", migrationTokens: "1",
      graduationSol: "1", migrationReserve: "1", platformFeeBps: 100, creatorFeeBps: 50, lpMode: "burn", protection: {}, startAt: new Date(), protectionEndAt: new Date(), createdAtChain: new Date(),
    } })).id);
    const mine = { address: a.wallet, userId: a.id }, theirs = { address: b.wallet, userId: null }, stranger = { address: k(), userId: null };
    const watched = await vault(a.id, "WATCH_ONLY", []), alone = await vault(a.id, "SQUADS_V4", [mine, stranger]), shared = await vault(a.id, "SQUADS_V4", [mine, theirs]);

    // Every listed table really has a row to lose; otherwise this test would prove nothing.
    for (const c of [...REMOVED, ...DETACHED]) expect(await count(c, a.id), c.join(".")).toBeGreaterThan(0);
    const before = Object.fromEntries(await Promise.all([...REMOVED, ...DETACHED].map(async (c) => [c.join("."), await count(c, b.id)] as const)));

    who.id = a.id;
    expect((await remove("delete")).status).toBe(400);
    expect(await count(["Session", "userId"], a.id)).toBe(1);
    expect((await remove("DELETE")).status).toBe(200);
    expect(who.signedOut).toBe(1);

    for (const c of [...REMOVED, ...DETACHED]) expect(await count(c, a.id), c.join(".")).toBe(0);
    expect(await db.walletSignature.count({ where: { address: a.wallet } })).toBe(0);
    expect(await db.user.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ status: "DELETED", email: null, emailVerified: null, username: null, adminRoleId: null, lastLoginAt: null });

    // The payment and the public token are still on record, without the account.
    expect(await db.feeReceipt.findUniqueOrThrow({ where: { id: a.receipt.id } })).toMatchObject({ userId: null, payerWallet: a.wallet, lamports: 50_000_000n });
    expect(await db.transaction.findUniqueOrThrow({ where: { id: a.tx.id } })).toMatchObject({ userId: null, status: "CONFIRMED" });
    expect(await db.token.findUniqueOrThrow({ where: { id: a.token.id }, include: { metadata: true } })).toMatchObject({ creatorId: null, metadata: { name: "T" } });
    expect(await db.tokenCreation.count({ where: { id: a.creation.id } })).toBe(1);

    const kept = (await db.project.findMany({ where: { id: { in: [draft.id, rejected.id, listed.id, withSale.id, withCurve.id] } } })).map((p) => p.id);
    expect(kept.sort()).toEqual([listed.id, withSale.id, withCurve.id].sort());
    expect((await db.vault.findMany({ where: { id: { in: [watched.id, alone.id, shared.id] } } })).map((v) => v.id)).toEqual([shared.id]);
    // The other member still opens the shared vault, with its history.
    const seen = await loadVaultFor(b.id, shared.id);
    expect(seen.vault.members).toHaveLength(2);
    expect(await db.vaultApproval.count({ where: { vaultTx: { vaultId: shared.id } } })).toBe(2);

    const after = Object.fromEntries(await Promise.all([...REMOVED, ...DETACHED].map(async (c) => [c.join("."), await count(c, b.id)] as const)));
    expect(after).toEqual({ ...before, "Referral.referredId": 0 }); // only the invitation by the closed account is gone
    expect((await db.user.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("ACTIVE");
  });

  it("the daily sweep finishes accounts that were closed before, and only those", async () => {
    const old = await fullAccount(3), active = await fullAccount(4);
    // What the former deletion left behind: settings, alerts, devices, tickets, copy settings.
    await db.session.deleteMany({ where: { userId: old.id } });
    await db.user.update({ where: { id: old.id }, data: { status: "DELETED", email: null, username: null } });
    expect(await count(["CopyAutomation", "userId"], old.id)).toBe(1);

    expect(await sweepDeletedAccounts()).toBeGreaterThanOrEqual(1);
    for (const c of [...REMOVED, ...DETACHED]) expect(await count(c, old.id), c.join(".")).toBe(0);
    expect(await count(["CopyAutomation", "userId"], active.id)).toBe(1);
    expect(await count(["UserSettings", "userId"], active.id)).toBe(1);
    expect(await sweepDeletedAccounts()).toBe(0); // nothing left to do
  });
});
