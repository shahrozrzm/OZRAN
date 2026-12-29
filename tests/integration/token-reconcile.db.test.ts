/**
 * BUG-005: a creator who closes the page after the wallet sent the token-creation transaction must still get the
 * token recorded, with its fee receipt, exactly once. The mint is sent at prepare; the monitor job finds the mint's
 * transaction on chain and runs the same verification as the submit route. RPC and the chain check are mocked; the
 * database is real.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

const chain = vi.hoisted(() => ({
  /** mint → signatures for the address, newest first (as the RPC returns them) */
  sigs: new Map<string, { signature: string; err: unknown }[]>(),
  /** signature → verification result; anything else is "pending" */
  verdict: new Map<string, unknown>(),
  calls: { notify: 0, sigLookups: 0 },
  /** runs inside the signature lookup: lets a test land a page submit between the lookup and the claim */
  onLookup: null as null | (() => Promise<void>),
}));
vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_n: string, method: string, params: unknown[]) => {
    if (method !== "getSignaturesForAddress") throw new Error(`unexpected RPC ${method}`);
    chain.calls.sigLookups++;
    if (chain.onLookup) await chain.onLookup();
    return chain.sigs.get(String(params[0])) ?? [];
  }),
}));
vi.mock("@/lib/solana/verify-token", () => ({
  verifyTokenCreation: vi.fn(async (sig: string) => chain.verdict.get(sig) ?? { status: "pending" }),
}));
vi.mock("@/lib/server/notify", () => ({ notify: vi.fn(async () => { chain.calls.notify++; }) }));
vi.mock("@/lib/server/audit", () => ({ audit: vi.fn(async () => {}) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const k = () => Keypair.generate().publicKey.toBase58();
const sig = () => bs58.encode(Keypair.generate().secretKey);
const confirmed = { status: "confirmed", feeLamports: 5000, name: "Rec", symbol: "REC", blockTime: 1_765_000_000, platformFeePaid: 50_000_000n };
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

describe.skipIf(!url)("token creation recovery (BUG-005)", async () => {
  const { db } = await import("@/lib/server/db");
  const { reconcileCreations, RECONCILE } = await import("@/lib/server/token-creations");
  const users: string[] = [];
  const mints: string[] = [];
  afterAll(async () => {
    await db.feeReceipt.deleteMany({ where: { userId: { in: users } } });
    await db.transaction.deleteMany({ where: { userId: { in: users } } });
    const metas = (await db.tokenCreation.findMany({ where: { userId: { in: users } }, select: { metadataId: true } })).map((c) => c.metadataId);
    await db.tokenCreation.deleteMany({ where: { userId: { in: users } } });
    await db.tokenMetadata.deleteMany({ where: { id: { in: metas } } });
    await db.token.deleteMany({ where: { mint: { in: mints } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });
  beforeEach(() => { chain.sigs.clear(); chain.verdict.clear(); chain.calls.notify = 0; chain.calls.sigLookups = 0; chain.onLookup = null; });

  async function creation(o: { status: "PREPARED" | "SUBMITTED"; mint?: string | null; createdAt?: Date; updatedAt?: Date; signature?: string }) {
    const user = await db.user.create({ data: {} });
    users.push(user.id);
    const mint = o.mint === undefined ? k() : o.mint;
    if (mint) mints.push(mint);
    const meta = await db.tokenMetadata.create({ data: { name: "Rec", symbol: "REC" } });
    return db.tokenCreation.create({ data: {
      userId: user.id, network: "devnet", program: "SPL_TOKEN", wallet: k(), mint, decimals: 6, totalSupply: "1000000", initialMint: "1000000",
      feeLamports: 50_000_000n, feeTreasury: k(), metadataId: meta.id, status: o.status, signature: o.signature ?? null,
      ...(o.createdAt ? { createdAt: o.createdAt } : {}), ...(o.updatedAt ? { updatedAt: o.updatedAt } : {}),
    } });
  }

  it("records a prepared creation whose page closed after signing: once, with one receipt", async () => {
    const c = await creation({ status: "PREPARED", createdAt: minutesAgo(5), updatedAt: minutesAgo(5) });
    const s = sig();
    chain.sigs.set(c.mint!, [{ signature: s, err: null }]);
    chain.verdict.set(s, confirmed);

    const first = await reconcileCreations();
    expect(first).toMatchObject({ claimed: 1, confirmed: 1, errors: 0 });
    const row = await db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } });
    expect(row).toMatchObject({ status: "CONFIRMED", signature: s, mint: c.mint });
    expect(row.tokenId).toBeTruthy();

    // A second run (and a late submit from the page) changes nothing: one token, one receipt, one notification.
    const second = await reconcileCreations();
    expect(second.claimed).toBe(0);
    expect(await db.token.count({ where: { mint: c.mint! } })).toBe(1);
    expect(await db.feeReceipt.count({ where: { creationId: c.id } })).toBe(1);
    expect(await db.feeReceipt.count({ where: { signature: s } })).toBe(1);
    expect(chain.calls.notify).toBe(1);
  });

  it("takes the oldest successful transaction of the mint (an attempt that failed first is skipped)", async () => {
    const c = await creation({ status: "PREPARED", createdAt: minutesAgo(6), updatedAt: minutesAgo(6) });
    const failedFirst = sig(), created = sig(), later = sig();
    chain.sigs.set(c.mint!, [{ signature: later, err: null }, { signature: created, err: null }, { signature: failedFirst, err: { InstructionError: [0, "Custom"] } }]);
    chain.verdict.set(created, confirmed);
    await reconcileCreations();
    expect(await db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "CONFIRMED", signature: created });
  });

  it("leaves alone a prepared creation with no transaction on chain, one too new, one too old, and one with no mint", async () => {
    const none = await creation({ status: "PREPARED", createdAt: minutesAgo(5) });
    const fresh = await creation({ status: "PREPARED", createdAt: minutesAgo(0.5) });
    const old = await creation({ status: "PREPARED", createdAt: minutesAgo(RECONCILE.preparedMaxAgeMs / 60_000 + 5) });
    const noMint = await creation({ status: "PREPARED", mint: null, createdAt: minutesAgo(5) });
    for (const c of [fresh, old]) {
      const s = sig();
      chain.sigs.set(c.mint!, [{ signature: s, err: null }]);
      chain.verdict.set(s, confirmed);
    }
    await reconcileCreations();
    for (const c of [none, fresh, old, noMint]) {
      expect(await db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "PREPARED", signature: null });
    }
  });

  it("does not take over a creation the page submitted meanwhile with its own transaction", async () => {
    const c = await creation({ status: "PREPARED", createdAt: minutesAgo(5) });
    const own = sig(), other = sig();
    chain.sigs.set(c.mint!, [{ signature: other, err: null }]);
    chain.verdict.set(other, confirmed);
    // The page's submit lands between the job's lookup and its claim.
    chain.onLookup = async () => { await db.tokenCreation.update({ where: { id: c.id }, data: { status: "SUBMITTED", signature: own } }); };
    const r = await reconcileCreations();
    expect(chain.calls.sigLookups).toBeGreaterThanOrEqual(1);
    expect(r.claimed).toBe(0);
    expect(await db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "SUBMITTED", signature: own });
  });

  it("finishes a submitted creation whose page closed before the result came back", async () => {
    const s = sig();
    const c = await creation({ status: "SUBMITTED", signature: s, createdAt: minutesAgo(10), updatedAt: minutesAgo(10) });
    chain.verdict.set(s, confirmed);
    const r = await reconcileCreations();
    expect(r.confirmed).toBeGreaterThanOrEqual(1);
    expect(await db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "CONFIRMED" });
    expect(await db.feeReceipt.count({ where: { creationId: c.id } })).toBe(1);
  });
});
