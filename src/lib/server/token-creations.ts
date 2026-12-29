import "server-only";
import { db } from "./db";
import { notify } from "./notify";
import { audit } from "./audit";
import { serverEnv } from "@/lib/env";
import { verifyTokenCreation } from "@/lib/solana/verify-token";
import type { TokenCreation } from "@/generated/prisma/client";
import { emitEvent } from "./webhooks";
import { rpc } from "./rpc";
import { paymentFacts, writeReceipt, type FeePaid } from "./fee-receipts";
import type { NetworkId } from "@/lib/env";
import { FORMER_SITE_HOSTS } from "@/lib/site-address";

export function metadataUri(metadataId: string) {
  return `${serverEnv().appUrl.replace(/\/$/, "")}/api/tokens/metadata/${metadataId}`;
}

/** The same file at every address of the site: a token signed just before a change of address must still be recognised. */
export function metadataUris(metadataId: string): string[] {
  const current = metadataUri(metadataId);
  return [current, ...FORMER_SITE_HOSTS.map((h) => `https://${h}${new URL(current).pathname}`)];
}

/** Re-checks a submitted creation on-chain and records the outcome. Idempotent. */
export async function finalizeCreation(c: TokenCreation, opts: { attempts?: number } = {}) {
  if (c.status !== "SUBMITTED" || !c.signature || !c.mint) return c;
  const attempts = opts.attempts ?? 1;
  let result: Awaited<ReturnType<typeof verifyTokenCreation>> = { status: "pending" };
  for (let i = 0; i < attempts; i++) {
    result = await verifyTokenCreation(c.signature, {
      network: c.network,
      wallet: c.wallet,
      mint: c.mint,
      program: c.program,
      decimals: c.decimals,
      supply: BigInt(c.totalSupply.toFixed(0)),
      uris: metadataUris(c.metadataId),
      revokeMint: c.revokeMint,
      revokeFreeze: c.revokeFreeze,
      immutableMeta: c.immutableMeta,
      fee: c.feeLamports > 0n && c.feeTreasury ? { lamports: c.feeLamports, treasury: c.feeTreasury } : null,
    });
    if (result.status !== "pending") break;
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, 2500));
  }
  if (result.status === "pending") {
    // Blockhashes expire after ~150 slots; after 5 minutes a still-missing tx will never land.
    if (Date.now() - c.updatedAt.getTime() > 5 * 60_000) {
      // Only a creation still SUBMITTED with this very signature expires: another caller may have confirmed or failed it
      // meanwhile (an RPC node that is behind still answers "pending"), or it was re-submitted with a new transaction.
      await db.tokenCreation.updateMany({
        where: { id: c.id, status: "SUBMITTED", signature: c.signature },
        data: { status: "EXPIRED", error: "Transaction was not found on-chain" },
      });
      return db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } });
    }
    return c;
  }
  const network = c.network;
  const netLabel = network;
  // BUG-015: one transaction can create two prepared mints and pay one fee; the balance check passes for both. The fee
  // is counted once: a creation whose fee receipt belongs to another creation fails instead of breaking the unique key.
  if (result.status === "confirmed" && c.feeTreasury && result.platformFeePaid > 0n) {
    const receipt = await db.feeReceipt.findUnique({ where: { signature_network_feeKey: { signature: c.signature, network, feeKey: "token_creation" } } });
    if (receipt && receipt.creationId !== c.id) result = { status: "failed", reason: "The platform fee in this transaction was already counted for another token creation" };
  }
  if (result.status === "failed") {
    // Claimed atomically: the submit route and the status poll can both get here for one creation.
    const claimed = await db.tokenCreation.updateMany({ where: { id: c.id, status: "SUBMITTED" }, data: { status: "FAILED", error: result.reason } });
    const updated = await db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } });
    if (claimed.count === 0) return updated;
    // BUG-017: the signature came from the client. A transaction that is not the user's own gets no record, and an
    // existing record is changed only if it is this user's and not confirmed: never another user's, never a success.
    if (!result.foreign) {
      await db.transaction.createMany({ data: [{ userId: c.userId, network, signature: c.signature, kind: "token_create", status: "FAILED", wallet: c.wallet, error: result.reason }], skipDuplicates: true });
      await db.transaction.updateMany({ where: { signature: c.signature, network, userId: c.userId, kind: "token_create", status: { not: "CONFIRMED" } }, data: { status: "FAILED", error: result.reason } });
    }
    await notify(c.userId, "TX_FAILED", { title: "notifications.txFailed.title", body: "notifications.txFailed.body", data: { kind: "token_create" }, href: `/app/create?resume=${c.id}` });
    await audit({ action: "token.create_failed", category: "tx", actorId: c.userId, targetType: "TokenCreation", targetId: c.id, meta: { reason: result.reason, signature: c.signature } });
    return updated;
  }
  const meta = await db.tokenMetadata.findUniqueOrThrow({ where: { id: c.metadataId } });
  // Revenue ledger: only a fee the chain shows as received by the treasury, in this very transaction.
  const fee: FeePaid | null = c.feeTreasury && result.platformFeePaid > 0n ? {
    feeKey: "token_creation", network, userId: c.userId, payer: c.wallet, treasury: c.feeTreasury, lamports: c.feeLamports, signature: c.signature,
    paidAt: result.blockTime ? new Date(result.blockTime * 1000) : new Date(), description: `Token creation service: ${meta.symbol} (${c.mint})`, mint: c.mint, creationId: c.id,
  } : null;
  // The Terms the person agreed to when the creation was prepared, not those of today.
  const facts = fee && { ...(await paymentFacts(network, fee.paidAt)), termsVersion: c.termsVersion };
  const updated = await db.$transaction(async (tx) => {
    // Claim first: a second caller (submit route and status poll at once) waits on this row, then finds it already
    // confirmed and does nothing, so there is one token row, one receipt, one notification and one audit entry.
    const claimed = await tx.tokenCreation.updateMany({ where: { id: c.id, status: "SUBMITTED" }, data: { status: "CONFIRMED" } });
    if (claimed.count === 0) return null;
    const token = await tx.token.upsert({
      where: { mint_network: { mint: c.mint!, network } },
      update: {},
      create: { mint: c.mint!, network, program: c.program, decimals: c.decimals, name: result.name || meta.name, symbol: result.symbol || meta.symbol, creatorId: c.userId, creatorWallet: c.wallet, createSignature: c.signature!, verifiedAt: new Date() },
    });
    await tx.tokenMetadata.update({ where: { id: meta.id }, data: { tokenId: token.id } });
    await tx.transaction.upsert({ where: { signature_network: { signature: c.signature!, network } }, update: { status: "CONFIRMED" }, create: { userId: c.userId, network, signature: c.signature!, kind: "token_create", status: "CONFIRMED", wallet: c.wallet, feeLamports: BigInt(result.feeLamports), meta: { mint: c.mint, platformFeeLamports: c.feeLamports.toString() } } });
    // BUG-015 again, inside the transaction: a receipt that another creation got meanwhile undoes this confirmation.
    if (fee && facts && !(await writeReceipt(tx, fee, facts)) && !(await tx.feeReceipt.findUnique({ where: { creationId: c.id }, select: { id: true } }))) throw new Error("The platform fee of this transaction was already counted");
    return tx.tokenCreation.update({ where: { id: c.id }, data: { status: "CONFIRMED", tokenId: token.id, error: null } });
  });
  if (!updated) return db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } });
  await notify(c.userId, "TOKEN_CREATED", { title: "notifications.tokenCreated.title", body: "notifications.tokenCreated.body", data: { symbol: meta.symbol, network: netLabel }, href: `/app/tokens/${updated.tokenId}` });
  await audit({ action: "token.created", category: "tx", actorId: c.userId, targetType: "Token", targetId: updated.tokenId ?? undefined, meta: { mint: c.mint, network: netLabel, signature: c.signature, program: c.program } });
  await emitEvent(c.userId, "token.created", `token.created:${network}:${c.mint}`, { network, mint: c.mint, name: meta.name, symbol: meta.symbol, signature: c.signature, tokenId: updated.tokenId });
  return updated;
}

/**
 * BUG-005: recovery for creations whose page was closed after the wallet sent the transaction. Runs with the monitor
 * job (every 5 minutes after a user's change, else every 30, see db-wake.ts); each run handles at most `batch`
 * creations, oldest first. `preparedMaxAgeMs` covers two of the 30-minute slots, so one missed run loses nothing.
 *
 * - SUBMITTED: re-checked with `finalizeCreation` (confirmed, failed, or expired after 5 minutes not found).
 * - PREPARED with a mint (the mint is sent at prepare): the mint's transaction is looked up on chain. If one exists,
 *   the creation is claimed for it exactly as the submit route does, then `finalizeCreation` verifies it on chain.
 *   A transaction lands within a few minutes of prepare or never (its blockhash expires), so only creations between
 *   `minAgeMs` and `preparedMaxAgeMs` old are looked at; older ones stay PREPARED as before.
 *
 * Nothing is recorded without the same on-chain verification as the submit route. A failure of one creation is
 * logged and counted, and never stops the others.
 */
export const RECONCILE = { minAgeMs: 2 * 60_000, preparedMaxAgeMs: 75 * 60_000, submittedMaxAgeMs: 24 * 3_600_000, batch: 5 } as const;

export async function reconcileCreations(now = Date.now()) {
  const report = { checked: 0, claimed: 0, confirmed: 0, failed: 0, expired: 0, errors: 0 };
  const count = (status: string) => {
    if (status === "CONFIRMED") report.confirmed++;
    else if (status === "FAILED") report.failed++;
    else if (status === "EXPIRED") report.expired++;
  };
  const minAge = new Date(now - RECONCILE.minAgeMs);
  // One query for both kinds: the job runs every 5 minutes and usually finds nothing, so its fixed cost stays small.
  const due = await db.tokenCreation.findMany({
    where: { OR: [
      { status: "SUBMITTED", updatedAt: { lt: minAge, gte: new Date(now - RECONCILE.submittedMaxAgeMs) } },
      { status: "PREPARED", mint: { not: null }, createdAt: { lt: minAge, gte: new Date(now - RECONCILE.preparedMaxAgeMs) } },
    ] },
    orderBy: { createdAt: "asc" },
    take: RECONCILE.batch,
  });
  for (const c of due) {
    report.checked++;
    try {
      if (c.status === "SUBMITTED") {
        count((await finalizeCreation(c)).status);
        continue;
      }
      const signature = await findMintCreationSignature(c.network, c.mint!);
      if (!signature) continue;
      // Same claim as the submit route: only a creation still PREPARED for this mint; a submit that got there first wins.
      const claimed = await db.tokenCreation.updateMany({ where: { id: c.id, status: "PREPARED", mint: c.mint }, data: { status: "SUBMITTED", signature } });
      if (claimed.count === 0) continue;
      report.claimed++;
      count((await finalizeCreation(await db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } }))).status);
    } catch (e) {
      report.errors++;
      console.error("[token-reconcile] recovery failed", c.id, e);
    }
  }
  return report;
}

/**
 * The transaction that created `mint`, or null if the chain shows none. The mint keypair is made in the browser for
 * one creation and signs only its creation transaction, and the account cannot exist before it, so the oldest
 * signature for the address is that transaction (the oldest successful one if an attempt failed first).
 */
export async function findMintCreationSignature(network: NetworkId, mint: string): Promise<string | null> {
  type Sig = { signature: string; err: unknown };
  const all: Sig[] = [];
  let before: string | undefined;
  let complete = false;
  for (let page = 0; page < 3 && !complete; page++) {
    const sigs = await rpc<Sig[]>(network, "getSignaturesForAddress", [mint, { limit: 1000, commitment: "confirmed", ...(before ? { before } : {}) }]);
    all.push(...sigs);
    complete = sigs.length < 1000;
    if (!complete) before = sigs[sigs.length - 1].signature;
  }
  // Not seen back to the first transaction: no guess. The user can still submit from the page.
  if (!complete) {
    console.warn("[token-reconcile] mint history too long to find its creation", network, mint);
    return null;
  }
  // Newest first: walk from the end.
  for (let i = all.length - 1; i >= 0; i--) if (!all[i].err) return all[i].signature;
  return all.length ? all[all.length - 1].signature : null;
}
