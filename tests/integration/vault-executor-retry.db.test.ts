/**
 * Regression (found by the live devnet executor run, 2026-12-10): a rate-limited RPC call after a leader's signal was
 * claimed used the signal up as FAILED, so the vault never copied the leader's exit. A transient RPC error must release
 * the claim so the next run retries; a real decision (here: the token still has a mint authority) is recorded once.
 * Real Postgres schema; the chain is mocked, nothing touches a network.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";

const chain = vi.hoisted(() => ({ mintReply: "rateLimited" as "rateLimited" | "mintAuthority" }));
vi.mock("@/lib/server/rpc", async () => {
  const { ApiError } = await import("@/lib/server/api");
  return {
    rpc: vi.fn(async (_n: string, method: string) => {
      if (method !== "getAccountInfo") throw new Error(`unexpected RPC call: ${method}`);
      if (chain.mintReply === "rateLimited") throw new ApiError(502, "RPC_RATE_LIMITED", "Solana RPC rate limit reached.");
      return { value: { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: { parsed: { info: { mintAuthority: "Someone1111111111111111111111111111111111111", freezeAuthority: null } } } } };
    }),
  };
});
vi.mock("@/lib/vault/server", async () => {
  const { PublicKey } = await import("@solana/web3.js");
  // Stage C: a 0.3 % fee the owner accepted, self-exits off.
  return { loadVault: vi.fn(), loadPosition: vi.fn(async () => null), loadFeeConfig: vi.fn(async () => ({ config: PublicKey.default, treasury: new PublicKey(new Uint8Array(32).fill(7)), feeBps: 30 })), loadTerms: vi.fn(async () => ({ vault: PublicKey.default, maxFeeBps: 100, exitFloorBps: 0 })) };
});

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("vault executor: transient RPC errors", async () => {
  const { db } = await import("@/lib/server/db");
  const { runVaultAutomation, isTransientRpcError } = await import("@/lib/vault/executor");
  const { vaultContext } = await import("@/lib/vault/program");
  const { loadVault } = await import("@/lib/vault/server");
  const users: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });

  it("classifies errors", () => {
    expect(isTransientRpcError({ code: "RPC_RATE_LIMITED", message: "x" })).toBe(true);
    expect(isTransientRpcError(new Error("429 Too Many Requests"))).toBe(true);
    expect(isTransientRpcError(new Error("fetch failed"))).toBe(true);
    expect(isTransientRpcError(new Error("simulation failed: custom program error"))).toBe(false);
  });

  it("releases the claim on a rate limit and records the real decision on the next run", async () => {
    const key = Keypair.generate();
    const owner = Keypair.generate().publicKey;
    const c = vaultContext("devnet", owner)!;
    const nowSec = Math.floor(Date.now() / 1000);
    vi.mocked(loadVault).mockResolvedValue({
      owner, config: c.config, executor: key.publicKey, paused: false,
      policy: { maxBuy: 20_000_000n, dailyBuyCap: 50_000_000n, dailySellCount: 5, expiresAt: BigInt(nowSec + 86_400), allowSells: true, sellFloorBps: 0, mintRules: 0 },
      dayStart: 0n, boughtToday: 0n, sellsToday: 0, executions: 0n, openPositions: 0,
    });
    const user = await db.user.create({ data: {} });
    users.push(user.id);
    const leader = Keypair.generate().publicKey.toBase58();
    await db.copyFollow.create({ data: { userId: user.id, address: leader, label: "L", network: "devnet", fixedLamports: 5_000_000n, maxLamports: 20_000_000n } });
    const a = await db.copyAutomation.create({
      data: {
        userId: user.id, network: "devnet", kind: "VAULT", ownerWallet: owner.toBase58(), swigAddress: c.vault.toBase58(), walletAddress: c.vault.toBase58(),
        executor: key.publicKey.toBase58(), dailyCapLamports: 50_000_000n, maxTradeLamports: 20_000_000n, enabled: true, enabledAt: new Date((nowSec - 60) * 1000),
      },
    });
    const signal = { signature: "leader-buy-1", blockTime: nowSec - 5, side: "buy" as const, mint: new PublicKey(Keypair.generate().publicKey).toBase58(), decimals: 6, solLamports: "10000000", tokenAmount: "1", soldShareBps: null };
    const signalsOf = async () => [signal];

    chain.mintReply = "rateLimited";
    const first = await runVaultAutomation(a, key, Date.now(), signalsOf);
    expect(first).toMatchObject({ sent: 0, failed: 0, retried: 1 });
    expect(await db.copyExecution.count({ where: { automationId: a.id } })).toBe(0);

    chain.mintReply = "mintAuthority";
    const second = await runVaultAutomation(a, key, Date.now(), signalsOf);
    expect(second).toMatchObject({ sent: 0, skipped: 1, retried: 0 });
    const rows = await db.copyExecution.findMany({ where: { automationId: a.id } });
    expect(rows.map((r) => [r.status, r.reason])).toEqual([["SKIPPED", "mintAuthority"]]);

    // A third run does not claim the decided signal again.
    const third = await runVaultAutomation(a, key, Date.now(), signalsOf);
    expect(third).toMatchObject({ sent: 0, skipped: 0, retried: 0 });
  });
});
