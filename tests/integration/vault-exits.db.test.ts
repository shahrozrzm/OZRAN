/**
 * Copy bot stage A3 take-profit / stop-loss alerts (option b): the vault executor quotes held positions at most every
 * 5 minutes, notifies once per position and kind with a link that opens the one-click sell, and does nothing when both
 * thresholds are off. The PATCH route validates ranges and is audited. Real Postgres schema; chain and pool are mocked.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import { ACCOUNT_SIZE, AccountLayout } from "@solana/spl-token";
import { NextRequest } from "next/server";

const chain = vi.hoisted(() => ({ calls: [] as string[], balance: "1000", value: 0n, who: { id: "" }, simErr: null as unknown, wsolAfter: "" }));
vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_n: string, method: string) => {
    chain.calls.push(method);
    if (method === "getTokenAccountBalance") return { value: { amount: chain.balance } };
    // Stage C self-exit: the send path (blockhash, balance before, simulation with the WSOL balance after, send).
    if (method === "getLatestBlockhash") return { value: { blockhash: "11111111111111111111111111111111" } };
    if (method === "getMultipleAccounts") return { value: [null] };
    if (method === "simulateTransaction") return { value: { err: chain.simErr, accounts: [{ data: [chain.wsolAfter, "base64"] }] } };
    if (method === "sendTransaction") return "exit-signature";
    throw new Error(`unexpected ${method}`);
  }),
}));
vi.mock("@/lib/vault/server", async () => {
  const { PublicKey } = await import("@solana/web3.js");
  // Stage C: a 0.3 % fee the owner accepted, self-exits off unless a test says otherwise.
  return { loadVault: vi.fn(), loadPosition: vi.fn(), loadFeeConfig: vi.fn(async () => ({ config: PublicKey.default, treasury: new PublicKey(new Uint8Array(32).fill(7)), feeBps: 30 })), loadTerms: vi.fn(async () => ({ vault: PublicKey.default, maxFeeBps: 100, exitFloorBps: 0 })) };
});
vi.mock("@/lib/solana/cpmm", async (orig) => ({
  ...(await orig<typeof import("@/lib/solana/cpmm")>()),
  findSolPools: vi.fn(async () => [{}]),
  buildSwapIxs: vi.fn(() => [{ programId: (globalThis as { __cpmm?: unknown }).__cpmm, keys: [], data: Buffer.alloc(0) }]),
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
  const { loadVault, loadPosition, loadTerms, loadFeeConfig } = await import("@/lib/vault/server");
  const { CPMM } = await import("@/lib/solana/cpmm");
  (globalThis as { __cpmm?: unknown }).__cpmm = CPMM.devnet.programId;
  const { PATCH } = await import("@/app/api/copy-trade/automation/route");
  const users: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });
  beforeEach(() => { chain.calls = []; chain.balance = "1000"; chain.value = 0n; chain.simErr = null; chain.wsolAfter = ""; });
  /** A token account (WSOL) holding `amount`, base64, as the simulation returns it. */
  const wsolAccount = (amount: bigint) => {
    const b = Buffer.alloc(ACCOUNT_SIZE);
    AccountLayout.encode({ mint: PublicKey.default, owner: PublicKey.default, amount, delegateOption: 0, delegate: PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default }, b);
    return b.toString("base64");
  };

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

  // ---- Stage C ----

  it("stops with a clear reason when the owner has not accepted the current fee", async () => {
    const s = await setup(5_000, null);
    vi.mocked(loadTerms).mockResolvedValueOnce(null);
    await s.runFresh();
    expect(await db.copyAutomation.findUniqueOrThrow({ where: { id: s.a.id } })).toMatchObject({ enabled: false, lastError: "Stopped: turn automation on again to accept the updated terms" });
    const t = await setup(5_000, null);
    vi.mocked(loadTerms).mockResolvedValueOnce({ vault: PublicKey.default, maxFeeBps: 20, exitFloorBps: 0 });
    await t.runFresh();
    expect((await db.copyAutomation.findUniqueOrThrow({ where: { id: t.a.id } })).lastError).toMatch(/0\.3%\) is above what you accepted/);
    const u = await setup(5_000, null);
    vi.mocked(loadFeeConfig).mockResolvedValueOnce(null);
    await u.runFresh();
    expect((await db.copyAutomation.findUniqueOrThrow({ where: { id: u.a.id } })).lastError).toMatch(/fee is not set up/);
    expect(chain.calls).toEqual([]); // stopped before any trade
  });

  it("sells the whole position itself when the owner signed the matching floor, and says so", async () => {
    const s = await setup(5_000, 2_500);
    vi.mocked(loadTerms).mockResolvedValue({ vault: PublicKey.default, maxFeeBps: 100, exitFloorBps: 7_500 }); // = stop-loss level
    chain.value = 16_000_000n; // +60 %
    chain.wsolAfter = wsolAccount(15_952_000n);
    await s.runFresh();
    vi.mocked(loadTerms).mockResolvedValue({ vault: PublicKey.default, maxFeeBps: 100, exitFloorBps: 0 });
    expect(chain.calls).toContain("sendTransaction");
    const ex = await db.copyExecution.findFirstOrThrow({ where: { automationId: s.a.id, leader: "exit" } });
    expect(ex).toMatchObject({ side: "sell", status: "SENT", signature: "exit-signature", reason: "tp", mint: s.mint });
    const [n, ...rest] = await s.alerts();
    expect(rest).toEqual([]);
    expect(n.title).toBe("notifications.copyTakeProfitSold.title");
  });

  it("only notifies when the signed floor does not match the saved levels, or the exit is refused", async () => {
    const stale = await setup(5_000, 2_500);
    vi.mocked(loadTerms).mockResolvedValue({ vault: PublicKey.default, maxFeeBps: 100, exitFloorBps: 15_000 }); // signed before the stop-loss was added
    chain.value = 16_000_000n;
    await stale.runFresh();
    expect(chain.calls).not.toContain("sendTransaction");
    expect((await stale.alerts()).map((n) => n.title)).toEqual(["notifications.copyTakeProfit.title"]);

    const refused = await setup(5_000, null);
    vi.mocked(loadTerms).mockResolvedValue({ vault: PublicKey.default, maxFeeBps: 100, exitFloorBps: 15_000 });
    chain.simErr = { InstructionError: [2, { Custom: 6022 }] }; // FloorNotMet
    const t = Date.now();
    await refused.runFresh(t);
    vi.mocked(loadTerms).mockResolvedValue({ vault: PublicKey.default, maxFeeBps: 100, exitFloorBps: 0 });
    expect(await db.copyExecution.count({ where: { automationId: refused.a.id, leader: "exit" } })).toBe(0); // claim released: may retry later
    expect((await refused.alerts()).map((n) => n.title)).toEqual(["notifications.copyTakeProfit.title"]);
  });
});
