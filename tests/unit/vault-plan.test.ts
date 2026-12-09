import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  DISCRIMINATORS, RULE_NO_FREEZE_AUTHORITY, RULE_NO_MINT_AUTHORITY, VAULT_SIZE, buildExecuteBuy, buildExecuteSell, buildSetPolicy,
  decodeVault, encodePolicy, signalId, vaultContext, type Policy, type VaultState,
} from "@/lib/vault/program";
import { checkVault, planSell, sellAmount } from "@/lib/vault/plan";

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const NOW = 1_800_000_000;
const policy: Policy = { maxBuy: 100_000_000n, dailyBuyCap: 500_000_000n, dailySellCount: 5, expiresAt: BigInt(NOW + 7 * 86_400), allowSells: true, sellFloorBps: 0, mintRules: RULE_NO_FREEZE_AUTHORITY | RULE_NO_MINT_AUTHORITY };

describe("trading vault client", () => {
  it("uses Anchor discriminators", () => {
    for (const [name, disc] of Object.entries(DISCRIMINATORS)) {
      const pre = /^[A-Z]/.test(name) ? `account:${name}` : `global:${snake(name)}`;
      expect([...createHash("sha256").update(pre).digest().subarray(0, 8)], name).toEqual([...disc]);
    }
  });

  it("encodes a policy and decodes a vault the way the program lays them out", () => {
    expect(encodePolicy(policy).length).toBe(29);
    const owner = Keypair.generate().publicKey, config = Keypair.generate().publicKey, exec = Keypair.generate().publicKey;
    const b = Buffer.alloc(VAULT_SIZE);
    Buffer.from(DISCRIMINATORS.Vault).copy(b, 0);
    owner.toBuffer().copy(b, 8); config.toBuffer().copy(b, 40); exec.toBuffer().copy(b, 72);
    b[104] = 0;
    encodePolicy(policy).copy(b, 105);
    b.writeBigInt64LE(123n, 134); b.writeBigUInt64LE(7n, 142); b[150] = 2; b.writeBigUInt64LE(9n, 151); b.writeUInt32LE(1, 159); b[163] = 254;
    const v = decodeVault(b);
    expect(v.owner.equals(owner) && v.config.equals(config) && v.executor.equals(exec)).toBe(true);
    expect(v.policy).toEqual(policy);
    expect([v.dayStart, v.boughtToday, v.sellsToday, v.executions, v.openPositions]).toEqual([123n, 7n, 2, 9n, 1]);
    expect(() => decodeVault(Buffer.alloc(VAULT_SIZE))).toThrow();
  });

  it("lists executor accounts in the program's order and keeps the vault from signing the outer transaction", async () => {
    const owner = Keypair.generate().publicKey;
    const c = vaultContext("devnet", owner)!;
    expect(vaultContext("mainnet", owner)).toBeNull(); // not deployed on mainnet, on purpose
    const mint = Keypair.generate().publicKey, exec = Keypair.generate().publicKey, swap = Keypair.generate().publicKey;
    const route = [{ pubkey: c.vault, isSigner: false, isWritable: false }];
    const signal = await signalId("5".repeat(88));
    expect(signal.length).toBe(32);
    const buy = buildExecuteBuy({ c, executor: exec, mint, signal, signalTs: 1n, amountIn: 2n, minOut: 3n, swapProgram: swap, route, routeData: new Uint8Array([9]) });
    expect(buy.keys.length).toBe(13);
    expect(buy.keys[0]).toEqual({ pubkey: exec, isSigner: true, isWritable: true });
    expect(buy.keys[9].pubkey.equals(swap)).toBe(true);
    expect(buy.keys.filter((k) => k.isSigner).map((k) => k.pubkey.toBase58())).toEqual([exec.toBase58()]);
    expect(buy.data.length).toBe(8 + 32 + 8 + 8 + 8 + 4 + 1);
    const sell = buildExecuteSell({ c, executor: exec, mint, signal, signalTs: 1n, shareBps: 5_000, minOut: 3n, positionPayer: exec, swapProgram: swap, route, routeData: new Uint8Array([9]) });
    expect(sell.keys.length).toBe(14);
    expect(sell.keys[5].pubkey.equals(exec)).toBe(true);
    expect(() => buildExecuteBuy({ c, executor: exec, mint, signal: new Uint8Array(31), signalTs: 1n, amountIn: 2n, minOut: 3n, swapProgram: swap, route, routeData: new Uint8Array() })).toThrow();
    const sp = buildSetPolicy(c, owner, policy);
    expect(sp.keys.map((k) => [k.isSigner, k.isWritable])).toEqual([[true, false], [false, true], [false, false]]);
  });
});

describe("vault automation rules", () => {
  const owner = Keypair.generate().publicKey, config = Keypair.generate().publicKey, executor = Keypair.generate().publicKey;
  const vault = (o: Partial<VaultState> = {}, p: Partial<Policy> = {}): VaultState => ({ owner, config, executor, paused: false, policy: { ...policy, ...p }, dayStart: 0n, boughtToday: 0n, sellsToday: 0, executions: 0n, openPositions: 0, ...o });
  const chk = (v: VaultState) => checkVault(v, { owner, config, executor, nowSec: NOW });

  it("accepts only a vault set up for OZRAN's executor", () => {
    expect(chk(vault())).toEqual({ ok: true, dailyCapLamports: 500_000_000n, maxBuyLamports: 100_000_000n, expiresAtSec: NOW + 7 * 86_400, allowSells: true });
    expect(chk(vault({ owner: PublicKey.default }))).toMatchObject({ reason: "notOwner" });
    expect(chk(vault({ config: PublicKey.default }))).toMatchObject({ reason: "wrongConfig" });
    expect(chk(vault({ executor: PublicKey.default }))).toMatchObject({ reason: "noExecutor" });
    expect(chk(vault({ paused: true }))).toMatchObject({ reason: "paused" });
    expect(chk(vault({}, { maxBuy: 0n }))).toMatchObject({ reason: "noPolicy" });
    expect(chk(vault({}, { expiresAt: BigInt(NOW) }))).toMatchObject({ reason: "expired" });
    expect(chk(vault({}, { expiresAt: BigInt(NOW + 31 * 86_400) }))).toMatchObject({ reason: "expiryTooFar" });
    expect(chk(vault({}, { dailyBuyCap: 5_000_000_001n }))).toMatchObject({ reason: "capTooHigh" });
  });

  it("plans sells from the leader's sold share", () => {
    const base = { signal: { side: "sell" as const, blockTime: NOW - 10, soldShareBps: 5_000 }, copySells: true, allowSells: true, enabledAtSec: NOW - 100, nowSec: NOW, positionAmount: 1_000n };
    expect(planSell(base)).toEqual({ shareBps: 5_000 });
    expect(planSell({ ...base, signal: { ...base.signal, side: "buy" } })).toEqual({ skip: "side" });
    expect(planSell({ ...base, enabledAtSec: NOW - 200, signal: { ...base.signal, blockTime: NOW - 111 } })).toEqual({ skip: "stale" });
    expect(planSell({ ...base, signal: { ...base.signal, blockTime: NOW - 101 } })).toEqual({ skip: "beforeStart" });
    expect(planSell({ ...base, signal: { ...base.signal, blockTime: null } })).toEqual({ skip: "beforeStart" });
    expect(planSell({ ...base, copySells: false })).toEqual({ skip: "notFollowed" });
    expect(planSell({ ...base, allowSells: false })).toEqual({ skip: "sellsOff" });
    expect(planSell({ ...base, positionAmount: null })).toEqual({ skip: "nothingToSell" });
    expect(planSell({ ...base, positionAmount: 0n })).toEqual({ skip: "nothingToSell" });
    expect(planSell({ ...base, signal: { ...base.signal, soldShareBps: null } })).toEqual({ skip: "noShare" });
    expect(planSell({ ...base, signal: { ...base.signal, soldShareBps: 10_001 } })).toEqual({ skip: "noShare" });
  });

  it("sizes sells exactly like the program", () => {
    // Same cases as programs/ozran-trading-vault/src/math.rs sell_sizing.
    expect(sellAmount(1_000n, 5_000, 1_000n)).toBe(500n);
    expect(sellAmount(1_000n, 10_000, 1_000n)).toBe(1_000n);
    expect(sellAmount(1_000n, 5_000, 600n)).toBe(500n);
    expect(sellAmount(1_000n, 10_000, 600n)).toBe(600n);
    expect(sellAmount(1_000n, 10_000, 5_000n)).toBe(1_000n);
    expect(sellAmount(1_000n, 0, 1_000n)).toBeNull();
    expect(sellAmount(1_000n, 10_001, 1_000n)).toBeNull();
    expect(sellAmount(0n, 5_000, 1_000n)).toBeNull();
    expect(sellAmount(1n, 1, 1_000n)).toBeNull();
    expect(sellAmount(1_000n, 10_000, 0n)).toBeNull();
  });
});
