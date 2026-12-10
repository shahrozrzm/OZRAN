/**
 * Copy bot stage A3 take-profit / stop-loss alerts (option b): the vault executor quotes held positions at most every
 * 5 minutes, notifies once per position and kind with a link that opens the one-click sell, and does nothing when both
 * thresholds are off. The PATCH route validates ranges and is audited. Real Postgres schema; chain and pool are mocked.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";
import { NextRequest } from "next/server";

const chain = vi.hoisted(() => ({ calls: [] as string[], balance: "1000", value: 0n, who: { id: "" } }));
vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_n: string, method: string) => {
    chain.calls.push(method);
    if (method === "getTokenAccountBalance") return { value: { amount: chain.balance } };
    throw new Error(`unexpected ${method}`);
  }),
}));
vi.mock("@/lib/vault/server", () => ({ loadVault: vi.fn(), loadPosition: vi.fn() }));
vi.mock("@/lib/solana/cpmm", async (orig) => ({
  ...(await orig<typeof import("@/lib/solana/cpmm")>()),
  findSolPools: vi.fn(async () => [{}]),
  quoteExactIn: vi.fn(() => ({ amountIn: 0n, out: chain.value, minOut: chain.value, fee: 0n, priceImpactPct: 0 })),
}));
vi.mock("@/lib/server/session", () => ({ requireUser: vi.fn(async () => ({ user: { id: chain.who.id, status: "ACTIVE" } })) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("copy bot take-profit / stop-loss alerts", async () => {
  const { db } = await import("@/lib/server/db");
  const { runVaultAutomation } = await import("@/lib/vault/executor");
  const { vaultContext } = await import("@/lib/vault/program");
  const { loadVault, loadPosition } = await import("@/lib/vault/server");
  const { PATCH } = await import("@/app/api/copy-trade/automation/route");
  const users: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });
  beforeEach(() => { chain.calls = []; chain.balance = "1000"; chain.value = 0n; });

  async function setup(tp: number | null, sl: number | null) {
    const key = Keypair.generate();
    const owner = Keypair.generate().publicKey;
    const c = vaultContext("devnet", owner)!;
    const nowSec = Math.floor(Date.now() / 1000);
    vi.mocked(loadVault).mockResolvedValue({
      owner, config: c.config, executor: key.publicKey, paused: false,
      policy: { maxBuy: 20_000_000n, dailyBuyCap: 50_000_000n, dailySellCount: 5, expiresAt: BigInt(nowSec + 86_400), allowSells: true, sellFloorBps: 0, mintRules: 0 },
      dayStart: 0n, boughtToday: 0n, sellsToday: 0, executions: 0n, openPositions: 1,
    });
    // A position of 1,000 token units that cost 0.01 SOL.
    vi.mocked(loadPosition).mockResolvedValue({ vault: c.vault, mint: owner, amount: 1000n, cost: 10_000_000n, openedTs: BigInt(nowSec - 3600), payer: owner } as never);
    const user = await db.user.create({ data: {} });
    users.push(user.id);
    chain.who.id = user.id;
    const a = await db.copyAutomation.create({
      data: {
        userId: user.id, network: "devnet", kind: "VAULT", ownerWallet: owner.toBase58(), swigAddress: c.vault.toBase58(), walletAddress: c.vault.toBase58(),
        executor: key.publicKey.toBase58(), dailyCapLamports: 50_000_000n, maxTradeLamports: 20_000_000n, enabled: true, enabledAt: new Date((nowSec - 600) * 1000),
        takeProfitBps: tp, stopLossBps: sl,
      },
    });
    const mint = Keypair.generate().publicKey.toBase58();
    await db.copyExecution.create({ data: { automationId: a.id, leader: "L", signalSignature: `buy-${mint}`, side: "buy", mint, lamports: 10_000_000n, status: "CONFIRMED" } });
    const fresh = () => db.copyAutomation.findUniqueOrThrow({ where: { id: a.id } });
    const runFresh = async (at = Date.now()) => runVaultAutomation(await fresh(), key, at, async () => []);
    const alerts = () => db.notification.findMany({ where: { userId: user.id, type: "COPY_TRADE" } });
    return { a, mint, user, runFresh, alerts };
  }

  it("notifies take-profit once per position, with a link to the one-click sell", async () => {
    const s = await setup(5_000, 2_500);
    chain.value = 16_000_000n; // +60 %
    const t = Date.now();
    await s.runFresh(t);
    const [n, ...rest] = await s.alerts();
    expect(rest).toEqual([]);
    expect(n).toMatchObject({ title: "notifications.copyTakeProfit.title", href: `/app/trade/copy?sell=${s.mint}`, data: { tokenAddress: s.mint, pct: "+60.0" } });
    // Later runs (after the 5-minute pause) see the same position and stay quiet.
    await s.runFresh(t + 6 * 60_000);
    expect(await s.alerts()).toHaveLength(1);
    expect(await db.copyAlert.count({ where: { automationId: s.a.id } })).toBe(1);
  });

  it("notifies stop-loss, and checks at most every 5 minutes", async () => {
    const s = await setup(null, 2_500);
    chain.value = 9_000_000n; // -10 %: no alert yet
    const t = Date.now();
    await s.runFresh(t);
    expect(await s.alerts()).toEqual([]);
    chain.value = 7_000_000n; // -30 %
    await s.runFresh(t + 60_000);
    expect(await s.alerts()).toEqual([]); // throttled
    await s.runFresh(t + 6 * 60_000);
    expect((await s.alerts()).map((n) => n.title)).toEqual(["notifications.copyStopLoss.title"]);
  });

  it("does nothing when both alerts are off, or the vault no longer holds the token", async () => {
    const off = await setup(null, null);
    chain.value = 100_000_000n;
    await off.runFresh();
    expect(chain.calls).toEqual([]);
    expect(await off.alerts()).toEqual([]);
    const gone = await setup(5_000, null);
    chain.balance = "0";
    await gone.runFresh();
    expect(await gone.alerts()).toEqual([]);
  });

  it("saves the thresholds through PATCH with range checks and an audit row", async () => {
    const s = await setup(null, null);
    const patch = (body: object) => PATCH(new NextRequest("http://localhost/api/copy-trade/automation", { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({}) });
    expect((await patch({ network: "devnet", takeProfitBps: 50, stopLossBps: null })).status).toBe(400);
    expect((await patch({ network: "devnet", takeProfitBps: null, stopLossBps: 9_600 })).status).toBe(400);
    expect((await patch({ network: "mainnet", takeProfitBps: 5_000, stopLossBps: null })).status).toBe(404);
    expect((await patch({ network: "devnet", takeProfitBps: 5_000, stopLossBps: 2_000 })).status).toBe(200);
    expect(await db.copyAutomation.findUniqueOrThrow({ where: { id: s.a.id } })).toMatchObject({ takeProfitBps: 5_000, stopLossBps: 2_000, exitsCheckedAt: null });
    expect(await db.auditLog.count({ where: { actorId: s.user.id, action: "copy.automation.exits" } })).toBe(1);
  });
});
