/**
 * Recording Raydium CPMM pool trades (Devnet and Mainnet) with the OZRAN swap fee, against the real Postgres schema.
 * The chain is mocked with parsed transactions shaped like the real ones (checked against devnet tx 2bmGHAKW…).
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const CPMM_DEVNET = "DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb";
const JUPITER = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const SYSTEM = "11111111111111111111111111111111";
const chain = vi.hoisted(() => ({ txs: new Map<string, unknown>(), calls: [] as string[] }));
const who = vi.hoisted(() => ({ id: "" }));

vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (network: string, method: string, params: unknown[]) => {
    chain.calls.push(`${network}:${method}`);
    if (method === "getTransaction") return chain.txs.get(`${network}:${params[0] as string}`) ?? null;
    throw new Error(`unexpected RPC call: ${method}`);
  }),
}));
vi.mock("@/lib/server/session", () => ({ requireActiveUser: vi.fn(async () => ({ user: { id: who.id, status: "ACTIVE" } })) }));
vi.mock("@/lib/server/notify", () => ({ notify: vi.fn(async () => {}) }));
vi.mock("@/lib/market", () => ({ getPrices: vi.fn(async () => ({})) }));

// A real transaction signature is 64 bytes; the record route refuses anything else before calling the RPC.
const sig = () => bs58.encode(Keypair.generate().secretKey);
const k = () => Keypair.generate().publicKey.toBase58();

/** A sell of `tokens` for `solOut` lamports through a CPMM pool, optionally followed by a fee transfer to `treasury`. */
function poolSell(payer: string, mint: string, tokens: bigint, solOut: bigint, program: string, fee?: { treasury: string; lamports: number }) {
  const keys = [payer, k(), fee?.treasury ?? k()];
  const fees = BigInt(fee?.lamports ?? 0);
  return {
    blockTime: 1_765_360_755,
    meta: {
      err: null, fee: 5000,
      preBalances: [1_000_000_000, 0, fee ? 50_000_000 : 0],
      postBalances: [Number(1_000_000_000n + solOut - fees - 5000n), 0, fee ? 50_000_000 + fee.lamports : 0],
      preTokenBalances: [{ accountIndex: 1, mint, owner: payer, uiTokenAmount: { amount: (tokens * 2n).toString(), decimals: 6 } }],
      postTokenBalances: [{ accountIndex: 1, mint, owner: payer, uiTokenAmount: { amount: tokens.toString(), decimals: 6 } }],
    },
    transaction: { message: {
      accountKeys: keys.map((pubkey, i) => ({ pubkey, signer: i === 0 })),
      instructions: [
        { programId: program },
        ...(fee ? [{ programId: SYSTEM, program: "system", parsed: { type: "transfer", info: { source: payer, destination: fee.treasury, lamports: fee.lamports } } }] : []),
      ],
    } },
  };
}

describe.skipIf(!url)("recording pool trades with the OZRAN fee", async () => {
  const { db } = await import("@/lib/server/db");
  const { POST } = await import("@/app/api/trade/record/route");
  const user = await db.user.create({ data: {} });
  who.id = user.id;
  const payer = k();
  await db.wallet.create({ data: { userId: user.id, address: payer, verifiedAt: new Date() } });
  const treasury = k();
  const prev = await db.platformFee.findMany({ where: { key: { startsWith: "trading_bps" } } });
  await db.platformFee.deleteMany({ where: { key: { startsWith: "trading_bps" } } });
  await db.platformFee.create({ data: { key: "trading_bps", network: null, bps: 30, treasury, enabled: true } });
  afterAll(async () => {
    await db.platformFee.deleteMany({ where: { key: { startsWith: "trading_bps" } } });
    for (const r of prev) await db.platformFee.create({ data: r });
    await db.feeReceipt.deleteMany({ where: { userId: user.id } });
    await db.tradingHistory.deleteMany({ where: { userId: user.id } });
    await db.transaction.deleteMany({ where: { userId: user.id } });
    await db.wallet.deleteMany({ where: { userId: user.id } });
    await db.user.delete({ where: { id: user.id } });
  });

  const post = (body: object) => POST(new NextRequest("http://localhost/api/trade/record", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({}) });
  const json = async (r: Response) => (await r.json()) as { ok: boolean; data?: { trade: { route: string; network: string; inAmount: string; outAmount: string } }; error?: { message: string } };

  it("records a devnet pool sell, keeps the fee out of the traded amount, and issues one receipt", async () => {
    const s = sig();
    const mint = k();
    chain.txs.set(`devnet:${s}`, poolSell(payer, mint, 900_000_000_000n, 98_840_576n, CPMM_DEVNET, { treasury, lamports: 296_521 }));
    const r = await post({ signature: s, network: "devnet" });
    const body = await json(r);
    expect(r.status, JSON.stringify(body)).toBe(200);
    expect(body.data!.trade).toMatchObject({ route: "raydium-cpmm", network: "devnet", inAmount: "900000000000", outAmount: "98840576" });
    expect(chain.calls).toContain("devnet:getTransaction");
    const receipts = await db.feeReceipt.findMany({ where: { signature: s } });
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ feeKey: "trading_bps", network: "devnet", treasury, payerWallet: payer, lamports: 296_521n });
    // Recording again changes nothing.
    expect((await post({ signature: s, network: "devnet" })).status).toBe(200);
    expect(await db.feeReceipt.count({ where: { signature: s } })).toBe(1);
  });

  it("records a pool trade without a fee transfer, and issues no receipt", async () => {
    const s = sig();
    chain.txs.set(`devnet:${s}`, poolSell(payer, k(), 1_000n, 2_000_000n, CPMM_DEVNET));
    expect((await post({ signature: s, network: "devnet" })).status).toBe(200);
    expect(await db.feeReceipt.count({ where: { signature: s } })).toBe(0);
  });

  it("does not count a transfer to any address other than the configured treasury", async () => {
    const s = sig();
    chain.txs.set(`devnet:${s}`, poolSell(payer, k(), 1_000n, 2_000_000n, CPMM_DEVNET, { treasury: k(), lamports: 6_000 }));
    expect((await post({ signature: s, network: "devnet" })).status).toBe(200);
    expect(await db.feeReceipt.count({ where: { signature: s } })).toBe(0);
  });

  it("refuses transactions that are not a supported swap, a Jupiter swap on devnet, and other wallets' trades", async () => {
    const a = sig(); chain.txs.set(`devnet:${a}`, poolSell(payer, k(), 1n, 1n, k()));
    expect((await json(await post({ signature: a, network: "devnet" }))).error?.message).toMatch(/Not a supported swap/);
    const b = sig(); chain.txs.set(`devnet:${b}`, poolSell(payer, k(), 1n, 1n, JUPITER));
    expect((await post({ signature: b, network: "devnet" })).status).toBe(400);
    const c = sig(); chain.txs.set(`devnet:${c}`, poolSell(k(), k(), 1n, 1n, CPMM_DEVNET));
    expect((await post({ signature: c, network: "devnet" })).status).toBe(403);
  });

  it("still defaults to mainnet for existing Jupiter callers", async () => {
    const s = sig();
    chain.txs.set(`mainnet:${s}`, poolSell(payer, k(), 1_000n, 2_000_000n, JUPITER, { treasury, lamports: 6_000 }));
    const body = await json(await post({ signature: s }));
    expect(body.data!.trade).toMatchObject({ route: "jupiter", network: "mainnet" });
    expect(await db.feeReceipt.count({ where: { signature: s, network: "mainnet" } })).toBe(1);
  });

  it("records a fee paid to an allowed treasury even after the fee row moved to another one", async () => {
    const old = k();
    const saved = { t: process.env.PLATFORM_FEE_TREASURY, a: process.env.FEE_TREASURY_ALLOWLIST };
    process.env.PLATFORM_FEE_TREASURY = treasury; process.env.FEE_TREASURY_ALLOWLIST = old;
    try {
      const s = sig();
      chain.txs.set(`devnet:${s}`, poolSell(payer, k(), 1_000n, 2_000_000n, CPMM_DEVNET, { treasury: old, lamports: 6_000 }));
      expect((await post({ signature: s, network: "devnet" })).status).toBe(200);
      expect(await db.feeReceipt.findMany({ where: { signature: s } })).toMatchObject([{ treasury: old, lamports: 6_000n }]);
    } finally {
      for (const [n, v] of [["PLATFORM_FEE_TREASURY", saved.t], ["FEE_TREASURY_ALLOWLIST", saved.a]] as const) { if (v === undefined) delete process.env[n]; else process.env[n] = v; }
    }
  });

  it("never shows one user's recorded trade to another", async () => {
    const s = sig();
    chain.txs.set(`devnet:${s}`, poolSell(payer, k(), 1_000n, 2_000_000n, CPMM_DEVNET));
    expect((await post({ signature: s, network: "devnet" })).status).toBe(200);
    const other = await db.user.create({ data: {} });
    who.id = other.id;
    try {
      const r = await post({ signature: s, network: "devnet" });
      expect(r.status).toBe(409);
      expect(JSON.stringify(await r.json())).not.toContain(user.id);
    } finally { who.id = user.id; await db.user.delete({ where: { id: other.id } }); }
  });

  it("does not record a failed transaction that is not a swap", async () => {
    const s = sig();
    const tx = poolSell(payer, k(), 1n, 1n, k()) as { meta: { err: unknown } };
    tx.meta.err = { InstructionError: [0, "Custom"] };
    chain.txs.set(`devnet:${s}`, tx);
    expect((await json(await post({ signature: s, network: "devnet" }))).error?.message).toMatch(/Not a supported swap/);
    expect(await db.transaction.count({ where: { signature: s } })).toBe(0);
  });
});

