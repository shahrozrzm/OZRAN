/**
 * Copy bot stage A1 risk limits in the vault executor: 3 failures in a row stop it, turning it on again resets that,
 * no new position beyond 5, and a 20 % realised loss in 24 h stops it. Real Postgres schema; the chain is mocked.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";

const chain = vi.hoisted(() => ({ calls: [] as string[], wsol: "0", held: 0n }));
vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_n: string, method: string, params: unknown[]) => {
    chain.calls.push(method);
    if (method === "getTokenAccountBalance") return { value: { amount: chain.wsol } };
    if (method === "getMultipleAccounts") {
      const { AccountLayout } = await import("@solana/spl-token");
      const { PublicKey: PK } = await import("@solana/web3.js");
      const keys = (params[0] as string[]);
      return { value: keys.map(() => {
        const b = Buffer.alloc(AccountLayout.span);
        AccountLayout.encode({ mint: PK.default, owner: PK.default, amount: chain.held, delegateOption: 0, delegate: PK.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PK.default }, b);
        return { data: [b.toString("base64"), "base64"] };
      }) };
    }
    // A token with a live mint authority: any buy that gets this far is skipped, never sent.
    return { value: { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: { parsed: { info: { mintAuthority: "Someone1111111111111111111111111111111111111", freezeAuthority: null } } } } };
  }),
}));
vi.mock("@/lib/vault/server", async () => {
  const { PublicKey } = await import("@solana/web3.js");
  // Stage C: a 0.3 % fee the owner accepted, self-exits off.
  return { loadVault: vi.fn(), loadPosition: vi.fn(async () => null), loadFeeConfig: vi.fn(async () => ({ config: PublicKey.default, treasury: new PublicKey(new Uint8Array(32).fill(7)), feeBps: 30 })), loadTerms: vi.fn(async () => ({ vault: PublicKey.default, maxFeeBps: 100, exitFloorBps: 0 })) };
});

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const SOL = 1_000_000_000n;

describe.skipIf(!url)("vault executor: stage A1 risk limits", async () => {
  const { db } = await import("@/lib/server/db");
  const { runVaultAutomation } = await import("@/lib/vault/executor");
  const { vaultContext } = await import("@/lib/vault/program");
  const { loadVault } = await import("@/lib/vault/server");
  const users: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });
  beforeEach(() => { chain.calls = []; chain.wsol = "0"; chain.held = 0n; });

  async function setup(openPositions = 0) {
    const key = Keypair.generate();
    const owner = Keypair.generate().publicKey;
    const c = vaultContext("devnet", owner)!;
    const nowSec = Math.floor(Date.now() / 1000);
    vi.mocked(loadVault).mockResolvedValue({
      owner, config: c.config, executor: key.publicKey, paused: false,
      policy: { maxBuy: 20_000_000n, dailyBuyCap: 50_000_000n, dailySellCount: 5, expiresAt: BigInt(nowSec + 86_400), allowSells: true, sellFloorBps: 0, mintRules: 0 },
      dayStart: 0n, boughtToday: 0n, sellsToday: 0, executions: 0n, openPositions,
    });
    const user = await db.user.create({ data: {} });
    users.push(user.id);
    const leader = Keypair.generate().publicKey.toBase58();
    await db.copyFollow.create({ data: { userId: user.id, address: leader, label: "L", network: "devnet", fixedLamports: 5_000_000n, maxLamports: 20_000_000n } });
    const a = await db.copyAutomation.create({
      data: {
        userId: user.id, network: "devnet", kind: "VAULT", ownerWallet: owner.toBase58(), swigAddress: c.vault.toBase58(), walletAddress: c.vault.toBase58(),
        executor: key.publicKey.toBase58(), dailyCapLamports: 50_000_000n, maxTradeLamports: 20_000_000n, enabled: true, enabledAt: new Date((nowSec - 600) * 1000),
      },
    });
    const mint = new PublicKey(Keypair.generate().publicKey).toBase58();
    const signal = { signature: `buy-${mint}`, blockTime: nowSec - 5, side: "buy" as const, mint, decimals: 6, solLamports: "10000000", tokenAmount: "1", soldShareBps: null };
    const past = (n: number, data: object) => db.copyExecution.create({ data: { automationId: a.id, leader, signalSignature: `old-${n}`, mint, createdAt: new Date((nowSec - 300 + n) * 1000), ...data } });
    const run = () => runVaultAutomation(a, key, Date.now(), async () => [signal]);
    const state = () => db.copyAutomation.findUniqueOrThrow({ where: { id: a.id } });
    return { a, key, past, run, state };
  }

  it("stops after 3 failed trades in a row", async () => {
    const s = await setup();
    for (const n of [1, 2, 3]) await s.past(n, { status: "FAILED", reason: "simulation failed" });
    expect(await s.run()).toMatchObject({ sent: 0, skipped: 0 });
    expect(await s.state()).toMatchObject({ enabled: false, lastError: "Stopped: 3 failed trades in a row" });
    expect(chain.calls).toEqual([]);
  });

  it("does not stop when a success breaks the streak", async () => {
    const s = await setup();
    await s.past(1, { status: "FAILED" }); await s.past(2, { status: "CONFIRMED" }); await s.past(3, { status: "FAILED" }); await s.past(4, { status: "FAILED" });
    await s.run();
    expect((await s.state()).enabled).toBe(true);
  });

  it("counts only failures since the automation was turned on again", async () => {
    const s = await setup();
    for (const n of [1, 2, 3]) await s.past(n, { status: "FAILED" });
    const a = await db.copyAutomation.update({ where: { id: s.a.id }, data: { enabledAt: new Date() } });
    await runVaultAutomation(a, s.key, Date.now(), async () => []);
    expect(await s.state()).toMatchObject({ enabled: true, lastError: null });
  });

  it("does not open a sixth position while five are really held", async () => {
    const s = await setup(5);
    for (const n of [1, 2, 3, 4, 5]) await s.past(n, { side: "buy", status: "CONFIRMED", mint: Keypair.generate().publicKey.toBase58() });
    chain.held = 1_000n;
    expect(await s.run()).toMatchObject({ sent: 0, skipped: 1 });
    const rows = await db.copyExecution.findMany({ where: { automationId: s.a.id, signalSignature: { startsWith: "buy-" } } });
    expect(rows.map((r) => [r.status, r.reason])).toEqual([["SKIPPED", "maxPositions"]]);
    expect(chain.calls).toEqual(["getMultipleAccounts"]); // refused before the token was even read
  });

  it("allows a buy when the on-chain counter is stale (tokens moved out by the owner)", async () => {
    const s = await setup(5);
    for (const n of [1, 2, 3, 4, 5]) await s.past(n, { side: "buy", status: "CONFIRMED", mint: Keypair.generate().publicKey.toBase58() });
    chain.held = 0n;
    await s.run();
    const rows = await db.copyExecution.findMany({ where: { automationId: s.a.id, signalSignature: { startsWith: "buy-" } } });
    expect(rows.map((r) => r.reason)).toEqual(["mintAuthority"]); // passed the position limit, stopped at the token screen
  });

  it("stops at a 20 % realised loss in 24 h, and keeps going below it", async () => {
    const s = await setup();
    await s.past(1, { side: "sell", status: "CONFIRMED", pnlLamports: -3n * SOL });
    chain.wsol = (10n * SOL).toString(); // 3 / 13 ≈ 23 %
    await s.run();
    expect(await s.state()).toMatchObject({ enabled: false, lastError: "Stopped: daily loss limit reached (20% in 24 h)" });

    const t = await setup();
    await t.past(1, { side: "sell", status: "CONFIRMED", pnlLamports: -1n * SOL });
    await t.past(2, { side: "sell", status: "FAILED", pnlLamports: null });
    chain.wsol = (10n * SOL).toString(); // 1 / 11 ≈ 9 %
    await t.run();
    expect((await t.state()).enabled).toBe(true);
  });
});
