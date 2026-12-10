/**
 * Client for the ozran-trading-vault program (Phase 5b, docs/AUTO_SELL_PLAN.md): addresses, account decoders and
 * instruction builders. Pure (no I/O), shared by the browser (owner instructions) and the server executor.
 * Devnet only: the program is not audited and has no mainnet deployment.
 */
import { readI64LE, readU64LE, writeI64LE, writeU64LE } from "@/lib/solana/u64";
import { PublicKey, SystemProgram, TransactionInstruction, type AccountMeta } from "@solana/web3.js";
import {
  NATIVE_MINT, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createSyncNativeInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import type { NetworkId } from "@/lib/env";

/** Where the program and OZRAN's config live. Mainnet: none, on purpose. */
export const VAULT_DEPLOYMENTS: Partial<Record<NetworkId, { programId: PublicKey; admin: PublicKey }>> = {
  devnet: {
    programId: new PublicKey("5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg"),
    // The devnet deployer: upgrade authority and config admin (stop-only powers).
    admin: new PublicKey("ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK"),
  },
};
export const vaultDeployment = (network: NetworkId) => VAULT_DEPLOYMENTS[network] ?? null;

export const WSOL = NATIVE_MINT;
export const RULE_NO_FREEZE_AUTHORITY = 1;
export const RULE_NO_MINT_AUTHORITY = 2;
export const MAX_DAILY_BUY_LAMPORTS = 5_000_000_000n;
export const MAX_EXPIRY_SECONDS = 30 * 86_400;
export const DEFAULT_DAILY_SELLS = 5;

const DISC = {
  createVault: [29, 237, 247, 208, 193, 82, 54, 135],
  setPolicy: [40, 133, 12, 157, 235, 202, 2, 132],
  setExecutor: [92, 0, 234, 186, 174, 14, 56, 11],
  setPaused: [91, 60, 125, 192, 176, 225, 166, 218],
  withdraw: [183, 18, 70, 156, 148, 109, 161, 34],
  closeTokenAccount: [132, 172, 24, 60, 100, 156, 135, 97],
  closeVault: [141, 103, 17, 126, 72, 75, 29, 29],
  executeBuy: [14, 137, 248, 5, 172, 244, 183, 152],
  executeSell: [105, 247, 168, 116, 231, 104, 224, 46],
  Vault: [211, 8, 232, 43, 2, 152, 117, 119],
  Position: [170, 188, 143, 228, 122, 64, 247, 208],
  Config: [155, 12, 170, 224, 30, 250, 204, 130],
} as const;
export const DISCRIMINATORS = DISC;

const pda = (programId: PublicKey, seeds: (Buffer | Uint8Array)[]) => PublicKey.findProgramAddressSync(seeds, programId)[0];
export const configAddress = (programId: PublicKey, admin: PublicKey) => pda(programId, [Buffer.from("config"), admin.toBuffer()]);
export const vaultAddress = (programId: PublicKey, config: PublicKey, owner: PublicKey) => pda(programId, [Buffer.from("vault"), config.toBuffer(), owner.toBuffer()]);
export const positionAddress = (programId: PublicKey, vault: PublicKey, mint: PublicKey) => pda(programId, [Buffer.from("pos"), vault.toBuffer(), mint.toBuffer()]);
export const receiptAddress = (programId: PublicKey, vault: PublicKey, signal: Uint8Array) => pda(programId, [Buffer.from("exec"), vault.toBuffer(), signal]);
export const vaultAta = (vault: PublicKey, mint: PublicKey) => getAssociatedTokenAddressSync(mint, vault, true, TOKEN_PROGRAM_ID);

/** Everything the app needs for one user's vault on a network, or null where the program is not deployed. */
export function vaultContext(network: NetworkId, owner: PublicKey) {
  const d = vaultDeployment(network);
  if (!d) return null;
  const config = configAddress(d.programId, d.admin);
  const vault = vaultAddress(d.programId, config, owner);
  return { programId: d.programId, admin: d.admin, config, vault, wsolAta: vaultAta(vault, WSOL) };
}
export type VaultContext = NonNullable<ReturnType<typeof vaultContext>>;

export type Policy = {
  maxBuy: bigint; dailyBuyCap: bigint; dailySellCount: number; expiresAt: bigint; allowSells: boolean; sellFloorBps: number; mintRules: number;
};

// ---- encoding ----
const u8 = (n: number) => Buffer.from([n]);
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u64 = (n: bigint) => { const b = Buffer.alloc(8); writeU64LE(b, n); return b; };
const i64 = (n: bigint) => { const b = Buffer.alloc(8); writeI64LE(b, n); return b; };
const vec = (b: Uint8Array) => { const l = Buffer.alloc(4); l.writeUInt32LE(b.length); return Buffer.concat([l, Buffer.from(b)]); };
const data = (d: readonly number[], ...parts: Buffer[]) => Buffer.concat([Buffer.from(d), ...parts]);
export const encodePolicy = (p: Policy) => Buffer.concat([u64(p.maxBuy), u64(p.dailyBuyCap), u8(p.dailySellCount), i64(p.expiresAt), u8(p.allowSells ? 1 : 0), u16(p.sellFloorBps), u8(p.mintRules)]);

const w = (pubkey: PublicKey, isSigner = false): AccountMeta => ({ pubkey, isSigner, isWritable: true });
const r = (pubkey: PublicKey, isSigner = false): AccountMeta => ({ pubkey, isSigner, isWritable: false });
const ix = (programId: PublicKey, keys: AccountMeta[], d: Buffer) => new TransactionInstruction({ programId, keys, data: d });

// ---- owner instructions ----
export function buildCreateVault(c: VaultContext, owner: PublicKey) {
  return ix(c.programId, [w(owner, true), r(c.config), w(c.vault), r(SystemProgram.programId)], data(DISC.createVault));
}
/** Deposit SOL: wrap it into the vault's WSOL account (created if missing). Plain transfers; no program call. */
export function buildDepositSol(c: VaultContext, owner: PublicKey, lamports: bigint) {
  return [
    createAssociatedTokenAccountIdempotentInstruction(owner, c.wsolAta, c.vault, WSOL, TOKEN_PROGRAM_ID),
    SystemProgram.transfer({ fromPubkey: owner, toPubkey: c.wsolAta, lamports }),
    createSyncNativeInstruction(c.wsolAta),
  ];
}
const ownerKeys = (c: VaultContext, owner: PublicKey) => [r(owner, true), w(c.vault), r(c.config)];
export const buildSetPolicy = (c: VaultContext, owner: PublicKey, p: Policy) => ix(c.programId, ownerKeys(c, owner), data(DISC.setPolicy, encodePolicy(p)));
export const buildSetExecutor = (c: VaultContext, owner: PublicKey, executor: PublicKey) => ix(c.programId, ownerKeys(c, owner), data(DISC.setExecutor, executor.toBuffer()));
export const buildSetPaused = (c: VaultContext, owner: PublicKey, paused: boolean) => ix(c.programId, ownerKeys(c, owner), data(DISC.setPaused, u8(paused ? 1 : 0)));
/** Withdraw a token (WSOL included) to the owner's own token account, created idempotently first. */
export function buildWithdraw(c: VaultContext, owner: PublicKey, mint: PublicKey, amount: bigint, tokenProgram = TOKEN_PROGRAM_ID) {
  const from = getAssociatedTokenAddressSync(mint, c.vault, true, tokenProgram);
  const to = getAssociatedTokenAddressSync(mint, owner, false, tokenProgram);
  return [
    createAssociatedTokenAccountIdempotentInstruction(owner, to, owner, mint, tokenProgram),
    ix(c.programId, [r(owner, true), r(c.vault), r(mint), w(from), w(to), r(tokenProgram)], data(DISC.withdraw, u64(amount))),
  ];
}
export function buildCloseTokenAccount(c: VaultContext, owner: PublicKey, mint: PublicKey, tokenProgram = TOKEN_PROGRAM_ID) {
  const acct = getAssociatedTokenAddressSync(mint, c.vault, true, tokenProgram);
  return ix(c.programId, [w(owner, true), r(c.vault), w(acct), r(tokenProgram)], data(DISC.closeTokenAccount));
}
export const buildCloseVault = (c: VaultContext, owner: PublicKey) => ix(c.programId, [w(owner, true), w(c.vault)], data(DISC.closeVault));

// ---- executor instructions ----
type Exec = { c: VaultContext; executor: PublicKey; mint: PublicKey; signal: Uint8Array; signalTs: bigint; minOut: bigint; swapProgram: PublicKey; route: AccountMeta[]; routeData: Uint8Array };
function execKeys(p: Exec, positionPayer?: PublicKey) {
  const position = positionAddress(p.c.programId, p.c.vault, p.mint);
  return [
    w(p.executor, true), r(p.c.config), w(p.c.vault), w(receiptAddress(p.c.programId, p.c.vault, p.signal)), w(position),
    ...(positionPayer ? [w(positionPayer)] : []),
    r(WSOL), r(p.mint), w(p.c.wsolAta), w(vaultAta(p.c.vault, p.mint)), r(p.swapProgram), r(TOKEN_PROGRAM_ID), r(SystemProgram.programId),
    ...p.route,
  ];
}
export function buildExecuteBuy(p: Exec & { amountIn: bigint }) {
  if (p.signal.length !== 32) throw new Error("signal must be 32 bytes");
  return ix(p.c.programId, execKeys(p), data(DISC.executeBuy, Buffer.from(p.signal), i64(p.signalTs), u64(p.amountIn), u64(p.minOut), vec(p.routeData)));
}
export function buildExecuteSell(p: Exec & { shareBps: number; positionPayer: PublicKey }) {
  if (p.signal.length !== 32) throw new Error("signal must be 32 bytes");
  return ix(p.c.programId, execKeys(p, p.positionPayer), data(DISC.executeSell, Buffer.from(p.signal), i64(p.signalTs), u16(p.shareBps), u64(p.minOut), vec(p.routeData)));
}

// ---- decoding ----
function check(d: Uint8Array, disc: readonly number[]) {
  if (d.length < 8 || disc.some((b, i) => d[i] !== b)) throw new Error("wrong account type");
  return Buffer.from(d);
}
export type VaultState = { owner: PublicKey; config: PublicKey; executor: PublicKey; paused: boolean; policy: Policy; dayStart: bigint; boughtToday: bigint; sellsToday: number; executions: bigint; openPositions: number };
export function decodeVault(raw: Uint8Array): VaultState {
  const b = check(raw, DISC.Vault);
  let o = 8;
  const key = () => { const k = new PublicKey(b.subarray(o, o + 32)); o += 32; return k; };
  const rU8 = () => b[o++];
  const rU16 = () => { const v = b.readUInt16LE(o); o += 2; return v; };
  const rU32 = () => { const v = b.readUInt32LE(o); o += 4; return v; };
  const rU64 = () => { const v = readU64LE(b, o); o += 8; return v; };
  const rI64 = () => { const v = readI64LE(b, o); o += 8; return v; };
  const owner = key(), config = key(), executor = key(), paused = rU8() === 1;
  const policy: Policy = { maxBuy: rU64(), dailyBuyCap: rU64(), dailySellCount: rU8(), expiresAt: rI64(), allowSells: rU8() === 1, sellFloorBps: rU16(), mintRules: rU8() };
  return { owner, config, executor, paused, policy, dayStart: rI64(), boughtToday: rU64(), sellsToday: rU8(), executions: rU64(), openPositions: rU32() };
}
export type PositionState = { vault: PublicKey; mint: PublicKey; amount: bigint; cost: bigint; openedTs: bigint; payer: PublicKey };
export function decodePosition(raw: Uint8Array): PositionState {
  const b = check(raw, DISC.Position);
  return {
    vault: new PublicKey(b.subarray(8, 40)), mint: new PublicKey(b.subarray(40, 72)), amount: readU64LE(b, 72), cost: readU64LE(b, 80),
    openedTs: readI64LE(b, 88), payer: new PublicKey(b.subarray(96, 128)),
  };
}
export const POSITION_SIZE = 8 + 32 + 32 + 8 + 8 + 8 + 32 + 1;
export const VAULT_SIZE = 8 + 32 * 3 + 1 + 29 + 8 + 8 + 1 + 8 + 4 + 1;
export type ConfigState = { admin: PublicKey; pausedAll: boolean; revoked: PublicKey[]; swapPrograms: PublicKey[]; wsolMint: PublicKey };
export function decodeConfig(raw: Uint8Array): ConfigState {
  const b = check(raw, DISC.Config);
  const at = (o: number) => new PublicKey(b.subarray(o, o + 32));
  const revoked = Array.from({ length: 8 }, (_, i) => at(41 + i * 32)).filter((k) => !k.equals(PublicKey.default));
  const swapPrograms = [at(41 + 256), at(41 + 288)].filter((k) => !k.equals(PublicKey.default));
  return { admin: at(8), pausedAll: b[40] === 1, revoked, swapPrograms, wsolMint: at(41 + 320) };
}

/** The 32-byte signal id for a leader transaction: SHA-256 of its signature string. */
export async function signalId(signature: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(signature)));
}
