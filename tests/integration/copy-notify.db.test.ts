/**
 * Copy bot stage A3 notifications: confirmed and failed trades, the hourly skip summary, and the always-sent
 * "bot stopped" notice. Real Postgres schema; RPC mocked, nothing touches a network.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";

const chain = vi.hoisted(() => ({ statuses: new Map<string, unknown>() }));
vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_n: string, method: string, params: unknown[]) => {
    if (method === "getBalance") return { value: 1_000_000_000 };
    // Answers by signature; rows of other test files get null ("not seen yet") and stay untouched.
    if (method === "getSignatureStatuses") return { value: (params[0] as string[]).map((s) => chain.statuses.get(s) ?? null) };
    throw new Error(`unexpected RPC call in this test: ${method}`);
  }),
}));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("copy bot notifications", async () => {
  const { db } = await import("@/lib/server/db");
  const { notifyCopySkips, notifyCopyStopped } = await import("@/lib/copy-trade/notify");
  const { runCopyAutomation } = await import("@/lib/swig/executor");
  const users: string[] = [];
  const saved = { n: process.env.COPY_AUTOMATION_NETWORKS, k: process.env.SWIG_EXECUTOR_KEY };
  afterEach(() => {
    if (saved.n === undefined) delete process.env.COPY_AUTOMATION_NETWORKS; else process.env.COPY_AUTOMATION_NETWORKS = saved.n;
    if (saved.k === undefined) delete process.env.SWIG_EXECUTOR_KEY; else process.env.SWIG_EXECUTOR_KEY = saved.k;
  });
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });
  const newUser = async (notifyTxStatus = true) => {
    const u = await db.user.create({ data: { settings: { create: { notifyTxStatus } } } });
    users.push(u.id);
    return u;
  };
  const titles = async (userId: string) => (await db.notification.findMany({ where: { userId, type: "COPY_TRADE" }, orderBy: { createdAt: "asc" } })).map((n) => n.title);

  it("always announces a stopped bot, even with trade notifications off", async () => {
    const u = await newUser(false);
    await notifyCopyStopped(u.id, "3 failed trades in a row");
    const [n] = await db.notification.findMany({ where: { userId: u.id } });
    expect(n).toMatchObject({ type: "COPY_TRADE", title: "notifications.copyStopped.title", href: "/app/trade/copy", data: { reason: "3 failed trades in a row" } });
  });

  it("sends at most one skip summary per hour, and respects the preference", async () => {
    const u = await newUser();
    const now = Date.now();
    await notifyCopySkips(u.id, 0, now);
    await notifyCopySkips(u.id, 4, now);
    await notifyCopySkips(u.id, 2, now + 10 * 60_000);
    expect(await titles(u.id)).toEqual(["notifications.copyTradeSkipped.title"]);
    const off = await newUser(false);
    await notifyCopySkips(off.id, 3, now);
    expect(await titles(off.id)).toEqual([]);
  });

  it("announces confirmed and failed trades when the executor settles them", async () => {
    const exec = Keypair.generate();
    process.env.COPY_AUTOMATION_NETWORKS = "devnet";
    process.env.SWIG_EXECUTOR_KEY = JSON.stringify(Array.from(exec.secretKey));
    const u = await newUser();
    const k = () => Keypair.generate().publicKey.toBase58();
    // Disabled automation: the run only settles earlier sends, it starts nothing new.
    const a = await db.copyAutomation.create({ data: { userId: u.id, network: "devnet", kind: "VAULT", ownerWallet: k(), swigAddress: k(), walletAddress: k(), executor: exec.publicKey.toBase58(), dailyCapLamports: 1n, maxTradeLamports: 1n, enabled: false } });
    const mint = k();
    const ok = `tx-${k()}`, bad = `tx-${k()}`;
    const sold = await db.copyExecution.create({ data: { automationId: a.id, leader: k(), signalSignature: "s1", side: "sell", mint, status: "SENT", signature: ok, pnlLamports: 250_000_000n } });
    await db.copyExecution.create({ data: { automationId: a.id, leader: k(), signalSignature: "s2", side: "buy", mint, lamports: 10_000_000n, status: "SENT", signature: bad, createdAt: new Date(sold.createdAt.getTime() + 1000) } });
    chain.statuses.set(ok, { err: null, confirmationStatus: "confirmed" });
    chain.statuses.set(bad, { err: { InstructionError: [0, "Custom"] }, confirmationStatus: "confirmed" });
    await runCopyAutomation(Date.now(), { network: "devnet" });
    const ns = await db.notification.findMany({ where: { userId: u.id, type: "COPY_TRADE" }, orderBy: { createdAt: "asc" } });
    expect(ns.map((n) => n.title)).toEqual(["notifications.copyTradeSold.title", "notifications.copyTradeFailed.title"]);
    expect(ns[0].data).toMatchObject({ tokenAddress: mint, pnl: "+0.25", network: "devnet" });
  });
});
