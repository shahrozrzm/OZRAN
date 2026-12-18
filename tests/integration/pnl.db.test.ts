/**
 * Transaction Center P&L (GET /api/me/pnl): built only from the user's own verified records, with fees counted in
 * cost and proceeds, unrealized P&L priced only from indexed curve reserves (never estimated), and other users'
 * trades never mixed in.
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
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const SOL = "So11111111111111111111111111111111111111112";

describe.skipIf(!url)("transaction center P&L", async () => {
  const { db } = await import("@/lib/server/db");
  const pnlRoute = await import("@/app/api/me/pnl/route");
  const k = () => Keypair.generate().publicKey.toBase58();
  const users: string[] = [], curves: string[] = [];
  afterAll(async () => {
    await db.bondingCurve.deleteMany({ where: { id: { in: curves } } });
    await db.feeReceipt.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });

  async function seedUser() {
    const wallet = k();
    const u = await db.user.create({ data: { wallets: { create: [{ address: wallet, verifiedAt: new Date() }] } } });
    users.push(u.id);
    return { id: u.id, wallet };
  }
  async function curve(over: { phase?: "ACTIVE" | "MIGRATED"; pool?: string; vs?: string; vt?: string } = {}) {
    const c = await db.bondingCurve.create({ data: {
      address: k(), network: "devnet", mint: k(), creator: k(), platformTreasury: k(), decimals: 6, phase: over.phase ?? "ACTIVE", tokenSymbol: "PNL",
      virtualSol: "1", virtualToken: "1", vs: over.vs ?? "30000000000", vt: over.vt ?? "600000000000", realSol: "1", realToken: "1", curveSupply: "1",
      migrationTokens: "1", graduationSol: "1000000000", migrationReserve: "1", platformFeeBps: 100, creatorFeeBps: 50, lpMode: "burn", lpLockSeconds: 0,
      protection: {}, startAt: new Date(), protectionEndAt: new Date(), createdAtChain: new Date(), pool: over.pool ?? null,
    } });
    curves.push(c.id);
    return c;
  }
  let minute = 0;
  const trade = (curveId: string, trader: string, isBuy: boolean, solAmount: string, tokenAmount: string, platformFee: string, creatorFee: string) =>
    db.curveTrade.create({ data: {
      curveId, signature: `sig-${k()}`, eventIndex: 0, trader, isBuy, solAmount, tokenAmount, platformFee, creatorFee,
      vs: "1", vt: "1", realSol: "1", realToken: "1", ts: new Date(Date.UTC(2026, 11, 1, 0, minute++)),
    } });
  const get = async () => {
    const res = await pnlRoute.GET(new NextRequest("http://localhost/api/me/pnl"), undefined as never);
    return { status: res.status, body: await res.json() };
  };
  type Row = { mint: string; held: string; cost: string; realized: string; spent: string; received: string; unrealized: string | null; price: { source: string } | null; incomplete: boolean; buys: number; sells: number; symbol: string | null };

  it("requires sign-in", async () => {
    session.userId = "";
    expect((await get()).status).toBe(401);
  });

  it("curve trades: average cost with fees, realized on a partial sell, unrealized from indexed reserves", async () => {
    const alice = await seedUser(), bob = await seedUser();
    const c = await curve();
    // Buy 1: 100M into the curve + 1M + 0.5M fees = 101.5M paid for 3e9 base units.
    await trade(c.id, alice.wallet, true, "100000000", "3000000000", "1000000", "500000");
    // Buy 2: 200M + 2M + 1M = 203M for 3e9. Cost now 304.5M for 6e9.
    await trade(c.id, alice.wallet, true, "200000000", "3000000000", "2000000", "1000000");
    // Sell half: 180M gross − 2.7M fees = 177.3M received; cost out 152.25M → realized 25.05M.
    await trade(c.id, alice.wallet, false, "180000000", "3000000000", "1800000", "900000");
    // Bob's trade on the same curve must not count for Alice.
    await trade(c.id, bob.wallet, true, "999000000", "9000000000", "0", "0");

    session.userId = alice.id;
    const { status, body } = await get();
    expect(status).toBe(200);
    const rows = body.data.rows as Row[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      mint: c.mint, symbol: "PNL", buys: 2, sells: 1, held: "3000000000", cost: "152250000", realized: "25050000",
      spent: "304500000", received: "177300000", incomplete: false,
    });
    // 3e9 tokens × 30e9 / 600e9 = 150M worth at the indexed price → −2.25M unrealized.
    expect(rows[0].unrealized).toBe("-2250000");
    expect(rows[0].price).toMatchObject({ source: "curve", solReserve: "30000000000", tokenReserve: "600000000000" });
    expect(body.data.truncated).toBe(false);
  });

  it("swaps: the service fee from its receipt is added to cost and taken from proceeds; token-to-token swaps are left out", async () => {
    const erin = await seedUser();
    const mint = k();
    const buySig = `sig-${k()}`, sellSig = `sig-${k()}`;
    await db.tradingHistory.create({ data: { userId: erin.id, network: "devnet", wallet: erin.wallet, signature: buySig, inputMint: SOL, outputMint: mint, inAmount: "50000000", outAmount: "1000", createdAt: new Date(Date.UTC(2026, 11, 2)) } });
    await db.tradingHistory.create({ data: { userId: erin.id, network: "devnet", wallet: erin.wallet, signature: sellSig, inputMint: mint, outputMint: SOL, inAmount: "400", outAmount: "30000000", createdAt: new Date(Date.UTC(2026, 11, 3)) } });
    await db.tradingHistory.create({ data: { userId: erin.id, network: "devnet", wallet: erin.wallet, signature: `sig-${k()}`, inputMint: k(), outputMint: k(), inAmount: "1", outAmount: "1" } });
    const receipt = (signature: string, lamports: bigint) => ({ feeKey: "trading_bps", network: "devnet" as const, userId: erin.id, payerWallet: erin.wallet, treasury: k(), lamports, signature, paidAt: new Date(), description: "test" });
    await db.feeReceipt.create({ data: receipt(buySig, 500_000n) });
    await db.feeReceipt.create({ data: receipt(sellSig, 300_000n) });

    session.userId = erin.id;
    const rows = (await get()).body.data.rows as Row[];
    expect(rows).toHaveLength(1);
    // Cost 50.5M for 1000; sell 400 for 30M − 0.3M = 29.7M; cost out 20.2M → realized 9.5M. No curve: price unknown.
    expect(rows[0]).toMatchObject({ mint, buys: 1, sells: 1, held: "600", cost: "30300000", realized: "9500000", spent: "50500000", received: "29700000", unrealized: null, price: null });
  });

  it("a migrated curve gives the pool address to price in the browser, and leaves unrealized unknown here", async () => {
    const fay = await seedUser();
    const pool = k();
    const c = await curve({ phase: "MIGRATED", pool });
    await trade(c.id, fay.wallet, true, "100000000", "1000000", "0", "0");
    session.userId = fay.id;
    const rows = (await get()).body.data.rows as Row[];
    expect(rows[0]).toMatchObject({ held: "1000000", unrealized: null, price: { source: "pool", pool } });
  });

  it("a sell with no recorded buy is marked incomplete, not counted as profit", async () => {
    const gus = await seedUser();
    const c = await curve();
    await trade(c.id, gus.wallet, false, "100000000", "1000000", "0", "0");
    session.userId = gus.id;
    const rows = (await get()).body.data.rows as Row[];
    expect(rows[0]).toMatchObject({ realized: "0", received: "100000000", held: "0", unrealized: "0", incomplete: true });
  });

  it("a user with no records gets no rows", async () => {
    const u = await db.user.create({ data: {} }); users.push(u.id);
    session.userId = u.id;
    expect((await get()).body.data).toEqual({ rows: [], truncated: false });
  });
});
