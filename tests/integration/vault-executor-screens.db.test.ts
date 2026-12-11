/**
 * Copy bot stage A1: the vault executor applies the block-list and the pool screens before any buy, and records the
 * reason once. Real Postgres schema; the chain is mocked (clean mint, a fake CPMM pool), nothing touches a network.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import type { PoolState } from "@/lib/solana/cpmm";

const chain = vi.hoisted(() => ({ rpcCalls: 0, pool: null as unknown }));
vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async () => {
    chain.rpcCalls++;
    return { value: { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: { parsed: { info: { mintAuthority: null, freezeAuthority: null } } } } };
  }),
}));
vi.mock("@/lib/solana/cpmm", async (orig) => ({ ...(await orig<typeof import("@/lib/solana/cpmm")>()), findSolPools: vi.fn(async () => [chain.pool]) }));
vi.mock("@/lib/vault/server", async () => {
  const { PublicKey } = await import("@solana/web3.js");
  // Stage C: a 0.3 % fee the owner accepted, self-exits off.
  return { loadVault: vi.fn(), loadPosition: vi.fn(async () => null), loadFeeConfig: vi.fn(async () => ({ config: PublicKey.default, treasury: new PublicKey(new Uint8Array(32).fill(7)), feeBps: 30 })), loadTerms: vi.fn(async () => ({ vault: PublicKey.default, maxFeeBps: 100, exitFloorBps: 0 })) };
});

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const SOL = 1_000_000_000n;
const pool = (reserveSol: bigint, openTime: number): PoolState => ({
  pool: { enableCreatorFee: false, openTime: BigInt(openTime) } as PoolState["pool"],
  config: { tradeFeeRate: 2500n, creatorFeeRate: 0n } as PoolState["config"],
  reserve0: reserveSol, reserve1: 1_000_000_000n, reserveSol, reserveToken: 1_000_000_000n, solIs0: true,
});

describe.skipIf(!url)("vault executor: stage A1 screens", async () => {
  const { db } = await import("@/lib/server/db");
  const { runVaultAutomation } = await import("@/lib/vault/executor");
  const { vaultContext } = await import("@/lib/vault/program");
  const { loadVault } = await import("@/lib/vault/server");
  const users: string[] = [];
  const blocks: string[] = [];
  afterAll(async () => {
    await db.copyBlock.deleteMany({ where: { id: { in: blocks } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });
  beforeEach(() => { chain.rpcCalls = 0; });

  async function setup() {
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
    const mint = new PublicKey(Keypair.generate().publicKey).toBase58();
    const signal = { signature: `buy-${mint}`, blockTime: nowSec - 5, side: "buy" as const, mint, decimals: 6, solLamports: "10000000", tokenAmount: "1", soldShareBps: null };
    const run = async () => {
      const r = await runVaultAutomation(a, key, Date.now(), async () => [signal]);
      const rows = await db.copyExecution.findMany({ where: { automationId: a.id } });
      return { r, rows: rows.map((x) => [x.status, x.reason]) };
    };
    return { leader, mint, nowSec, run };
  }

  it("skips a buy from a blocked leader before any chain call", async () => {
    const s = await setup();
    blocks.push((await db.copyBlock.create({ data: { kind: "leader", value: s.leader, network: null, reason: "test" } })).id);
    const { r, rows } = await s.run();
    expect(r).toMatchObject({ sent: 0, skipped: 1 });
    expect(rows).toEqual([["SKIPPED", "blockedLeader"]]);
    expect(chain.rpcCalls).toBe(0);
  });

  it("skips a blocked token, but only on its network", async () => {
    const s = await setup();
    blocks.push((await db.copyBlock.create({ data: { kind: "mint", value: s.mint, network: "devnet", reason: "test" } })).id);
    expect((await s.run()).rows).toEqual([["SKIPPED", "blockedMint"]]);
  });

  it("skips a pool opened less than 10 minutes ago", async () => {
    const s = await setup();
    chain.pool = pool(100n * SOL, s.nowSec - 60);
    expect((await s.run()).rows).toEqual([["SKIPPED", "newPool"]]);
    expect(chain.rpcCalls).toBe(1); // the mint screen ran, then the pool screen refused
  });

  it("skips a pool below the Devnet liquidity floor", async () => {
    const s = await setup();
    chain.pool = pool(SOL / 10n, s.nowSec - 3600);
    expect((await s.run()).rows).toEqual([["SKIPPED", "lowLiquidity"]]);
  });
});
