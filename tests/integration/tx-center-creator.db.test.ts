/**
 * Transaction Center and Creator Studio: each user sees only their own records, statuses come from the verified
 * record (never upgraded), duplicate signatures appear once, and creator fees are summed from indexed trades.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/lib/server/session", () => ({
  requireUser: vi.fn(async () => {
    if (!session.userId) { const { Errors } = await import("@/lib/server/api"); throw Errors.unauthorized(); }
    return { user: { id: session.userId } };
  }),
}));
// The providers know no Devnet token, and may not answer at all.
vi.mock("@/lib/market", () => ({ getTokensByIds: vi.fn(async () => { throw new Error("down"); }) }));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("transaction center and creator studio", async () => {
  const { db } = await import("@/lib/server/db");
  const txRoute = await import("@/app/api/me/transactions/route");
  const historyRoute = await import("@/app/api/trade/history/route");
  const creatorRoute = await import("@/app/api/me/creator/route");
  const k = () => Keypair.generate().publicKey.toBase58();
  const users: string[] = [], curves: string[] = [], metas: string[] = [];
  afterAll(async () => {
    await db.bondingCurve.deleteMany({ where: { id: { in: curves } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.tokenMetadata.deleteMany({ where: { id: { in: metas } } });
  });

  async function seedUser() {
    const wallet = k();
    const u = await db.user.create({ data: { wallets: { create: [{ address: wallet, verifiedAt: new Date() }] } } });
    users.push(u.id);
    return { id: u.id, wallet };
  }
  async function curveFor(creator: string) {
    const c = await db.bondingCurve.create({ data: {
      address: k(), network: "devnet", mint: k(), creator, platformTreasury: k(), decimals: 6, phase: "ACTIVE", tokenSymbol: "TST",
      virtualSol: "1", virtualToken: "1", vs: "1", vt: "1", realSol: "250000000", realToken: "1", curveSupply: "1", migrationTokens: "1",
      graduationSol: "1000000000", migrationReserve: "1", platformFeeBps: 100, creatorFeeBps: 50, lpMode: "burn", lpLockSeconds: 0,
      protection: {}, startAt: new Date(), protectionEndAt: new Date(), createdAtChain: new Date(),
    } });
    curves.push(c.id);
    return c;
  }
  const trade = (curveId: string, trader: string, creatorFee: string, ts = new Date()) => db.curveTrade.create({ data: {
    curveId, signature: `sig-${k()}`, eventIndex: 0, trader, isBuy: true, solAmount: "100000000", tokenAmount: "5", platformFee: "1000000",
    creatorFee, vs: "1", vt: "1", realSol: "1", realToken: "1", ts,
  } });
  const get = async (mod: { GET: (r: NextRequest, c: never) => Promise<Response> }, path: string) => {
    const res = await mod.GET(new NextRequest(`http://localhost${path}`), undefined as never);
    return { status: res.status, body: await res.json() };
  };

  it("requires sign-in", async () => {
    session.userId = "";
    expect((await get(txRoute, "/api/me/transactions")).status).toBe(401);
    expect((await get(creatorRoute, "/api/me/creator")).status).toBe(401);
  });

  it("lists only the user's own transactions, with statuses from the verified record", async () => {
    const alice = await seedUser(), bob = await seedUser();
    const meta = await db.tokenMetadata.create({ data: { name: "Tx", symbol: "TXC" } }); metas.push(meta.id);
    await db.tokenCreation.create({ data: { userId: alice.id, network: "devnet", program: "SPL_TOKEN", wallet: alice.wallet, mint: k(), decimals: 6, totalSupply: "1", initialMint: "1", feeLamports: 50_000_000n, metadataId: meta.id, status: "SUBMITTED", signature: `sig-${k()}` } });
    const dup = `sig-${k()}`;
    await db.transaction.create({ data: { userId: alice.id, network: "devnet", signature: dup, kind: "swap", status: "FAILED", wallet: alice.wallet, feeLamports: 5000n, error: "Transaction failed on-chain" } });
    await db.tradingHistory.create({ data: { userId: alice.id, network: "devnet", wallet: alice.wallet, signature: dup, inputMint: k(), outputMint: k(), inAmount: "1", outAmount: "1" } });
    const c = await curveFor(k());
    await trade(c.id, alice.wallet, "500000");
    await trade(c.id, bob.wallet, "500000");

    session.userId = alice.id;
    const { status, body } = await get(txRoute, "/api/me/transactions");
    expect(status).toBe(200);
    const items = body.data.items as { kind: string; status: string; wallet: string; signature: string; platformFeeLamports: string | null }[];
    expect(items.every((i) => i.wallet === alice.wallet)).toBe(true);
    expect(items.find((i) => i.kind === "token_create")).toMatchObject({ status: "pending", platformFeeLamports: "50000000" });
    // The failed swap appears once, as failed: the success-only history row with the same signature is not added.
    expect(items.filter((i) => i.signature === dup)).toHaveLength(1);
    expect(items.find((i) => i.signature === dup)!.status).toBe("failed");
    expect(items.filter((i) => i.kind === "curve_buy")).toHaveLength(1);

    session.userId = bob.id;
    const other = (await get(txRoute, "/api/me/transactions")).body.data.items as { wallet: string }[];
    expect(other).toHaveLength(1);
    expect(other[0].wallet).toBe(bob.wallet);
  });

  it("BUG-018: a token creation and its transaction record appear once, with the network fee from the record", async () => {
    const erin = await seedUser();
    const meta = await db.tokenMetadata.create({ data: { name: "One", symbol: "ONE" } }); metas.push(meta.id);
    const signature = `sig-${k()}`, mint = k();
    await db.tokenCreation.create({ data: { userId: erin.id, network: "devnet", program: "SPL_TOKEN", wallet: erin.wallet, mint, decimals: 6, totalSupply: "1", initialMint: "1", feeLamports: 50_000_000n, metadataId: meta.id, status: "CONFIRMED", signature } });
    await db.transaction.create({ data: { userId: erin.id, network: "devnet", signature, kind: "token_create", status: "CONFIRMED", wallet: erin.wallet, feeLamports: 5000n } });

    session.userId = erin.id;
    const items = (await get(txRoute, "/api/me/transactions")).body.data.items as { source: string; signature: string; status: string; networkFeeLamports: string | null; platformFeeLamports: string | null; summary: { symbol?: string } }[];
    const forSig = items.filter((i) => i.signature === signature);
    expect(forSig).toHaveLength(1);
    expect(forSig[0]).toMatchObject({ source: "token_creation", status: "confirmed", networkFeeLamports: "5000", platformFeeLamports: "50000000", summary: { symbol: "ONE" } });
  });

  it("CR-14: shows OZRAN's fee of a swap, from the receipt of the same transaction on the same network", async () => {
    const frank = await seedUser();
    const paid = `sig-${k()}`, free = `sig-${k()}`;
    const swap = (signature: string) => ({ userId: frank.id, network: "mainnet" as const, wallet: frank.wallet, signature, inputMint: k(), outputMint: k(), inAmount: "1", outAmount: "1" });
    await db.tradingHistory.createMany({ data: [swap(paid), swap(free)] });
    const receipt = (network: "mainnet" | "devnet", signature: string, lamports: bigint) => ({ feeKey: "trading_bps", network, userId: frank.id, payerWallet: frank.wallet, treasury: k(), lamports, signature, paidAt: new Date(), description: "Swap" });
    await db.feeReceipt.createMany({ data: [receipt("mainnet", paid, 1_250_000n), receipt("devnet", free, 9n)] });
    try {
      session.userId = frank.id;
      const items = (await get(txRoute, "/api/me/transactions")).body.data.items as { signature: string; platformFeeLamports: string | null }[];
      expect(items.find((i) => i.signature === paid)!.platformFeeLamports).toBe("1250000");
      expect(items.find((i) => i.signature === free)!.platformFeeLamports).toBeNull();
      // Creator Studio keeps real and test SOL apart.
      expect((await get(creatorRoute, "/api/me/creator")).body.data.summary.platformFeesPaidLamports).toEqual({ mainnet: "1250000", devnet: "9" });
    } finally { await db.feeReceipt.deleteMany({ where: { payerWallet: frank.wallet } }); }
  });

  it("rejects a bad cursor", async () => {
    session.userId = users[0];
    expect((await get(txRoute, "/api/me/transactions?before=yesterday")).status).toBe(400);
  });

  it("creator studio shows only curves created by the user's verified wallets, with indexed creator fees", async () => {
    const carol = await seedUser(), dave = await seedUser();
    const mine = await curveFor(carol.wallet);
    await curveFor(dave.wallet);
    await trade(mine.id, k(), "300000");
    await trade(mine.id, k(), "200000");

    session.userId = carol.id;
    const { status, body } = await get(creatorRoute, "/api/me/creator");
    expect(status).toBe(200);
    const d = body.data;
    expect(d.curves).toHaveLength(1);
    expect(d.curves[0]).toMatchObject({ address: mine.address, creatorFeesLamports: "500000", indexedTrades: 2, progressBps: 2500 });
    expect(d.summary).toMatchObject({ activeCurves: 1, creatorFeesLamports: { devnet: "500000", mainnet: "0" } });
    expect(d.wallets).toEqual([carol.wallet]);
  });

  it("BUG-053: amounts of Devnet tokens come with their decimals, in the trade history and for locks", async () => {
    const gina = await seedUser();
    const mint = k(), unknown = k(), lock = k(), other = k();
    const token = await db.token.create({ data: { mint, network: "devnet", program: "SPL_TOKEN", decimals: 6, name: "Known", symbol: "KNW", creatorId: gina.id, creatorWallet: gina.wallet, createSignature: `sig-${k()}`, verifiedAt: new Date() } });
    await db.tradingHistory.create({ data: { userId: gina.id, network: "devnet", wallet: gina.wallet, signature: `sig-${k()}`, inputMint: "So11111111111111111111111111111111111111112", outputMint: mint, inAmount: "1000000000", outAmount: "2500000" } });
    const row = (address: string, m: string) => ({ address, network: "devnet" as const, mint: m, funder: gina.wallet, beneficiary: k(), category: "team", total: "1000000000", claimed: "250000000", startAt: new Date(), cliffAt: new Date(), endAt: new Date(Date.now() + 86_400_000) });
    await db.tokenLockRecord.createMany({ data: [row(lock, mint), row(other, unknown)] });
    try {
      session.userId = gina.id;
      const { tokens } = (await get(historyRoute, "/api/trade/history")).body.data;
      expect(tokens[mint]).toMatchObject({ symbol: "KNW", decimals: 6 });
      expect(tokens.So11111111111111111111111111111111111111112).toMatchObject({ symbol: "SOL", decimals: 9 });
      const locks = (await get(creatorRoute, "/api/me/creator")).body.data.locks as { address: string }[];
      expect(locks.find((l) => l.address === lock)).toMatchObject({ symbol: "KNW", decimals: 6, total: "1000000000", claimed: "250000000" });
      expect(locks.find((l) => l.address === other)).toMatchObject({ symbol: null, decimals: null });
    } finally {
      await db.tokenLockRecord.deleteMany({ where: { funder: gina.wallet } });
      await db.token.delete({ where: { id: token.id } });
    }
  });

  it("a user with no wallets gets empty lists, not other users' data", async () => {
    const u = await db.user.create({ data: {} }); users.push(u.id);
    session.userId = u.id;
    const d = (await get(creatorRoute, "/api/me/creator")).body.data;
    expect(d.curves).toEqual([]);
    expect(d.tokens).toEqual([]);
    expect(d.locks).toEqual([]);
  });
});
