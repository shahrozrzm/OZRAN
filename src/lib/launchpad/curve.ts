/**
 * Client for the bonding-curve and locker instructions of the ozran-launchpad program
 * (programs/ozran-launchpad/src/{curve,curve_math,locker}.rs). Pure: no network calls, usable in the browser, on the
 * server and in the cron worker. Math, layouts and instruction data mirror the Rust code byte for byte; the
 * cross-checks live in tests/unit/curve-client.test.ts.
 *
 * Status: the program is NOT independently audited. Curves follow the same Mainnet gate as fixed-price sales
 * (LAUNCHPAD_MAINNET_ENABLED, off by default).
 */
import { ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY, TransactionInstruction } from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID, NATIVE_MINT, TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { CPMM, cpmmAuthority, cpmmLpMint, cpmmObservation, cpmmPoolAddress, cpmmVault, sortMints, type CpmmNetwork } from "@/lib/solana/cpmm";
import { rentExempt, SIGNATURE_LAMPORTS } from "@/lib/solana/constants";
import { LAUNCHPAD_PROGRAM_ID } from "./program";

export const CURVE_IX = {
  create_curve: [169, 235, 221, 223, 65, 109, 120, 183],
  curve_buy: [176, 209, 141, 153, 19, 58, 36, 22],
  curve_sell: [238, 3, 173, 253, 176, 216, 165, 15],
  migrate: [155, 234, 231, 146, 236, 158, 162, 30],
  withdraw_lp: [225, 221, 45, 211, 49, 60, 51, 163],
  create_lock: [171, 216, 92, 167, 165, 8, 153, 90],
  claim_lock: [27, 108, 194, 40, 200, 46, 241, 210],
} as const;
export const CURVE_ACCOUNT = {
  Curve: [191, 180, 249, 66, 180, 71, 51, 182],
  Position: [170, 188, 143, 228, 122, 64, 247, 208],
  TokenLock: [73, 228, 144, 241, 154, 44, 93, 238],
} as const;
export const CURVE_EVENT = {
  CurveCreated: [207, 148, 202, 45, 236, 100, 171, 230],
  Traded: [225, 202, 73, 175, 147, 43, 160, 150],
  CurveGraduated: [3, 228, 116, 195, 148, 182, 240, 104],
  CurveMigrated: [73, 99, 54, 46, 71, 35, 47, 242],
  LpWithdrawn: [188, 10, 43, 60, 223, 238, 51, 153],
  LockCreated: [244, 216, 59, 77, 83, 47, 61, 196],
  LockClaimed: [226, 164, 109, 42, 115, 151, 115, 59],
} as const;

/** 8-byte discriminator + Curve::INIT_SPACE / Position::INIT_SPACE / TokenLock::INIT_SPACE. */
export const CURVE_SIZE = 8 + 460;
export const POSITION_SIZE = 8 + 121;
export const TOKEN_LOCK_SIZE = 8 + 284;

/**
 * SOL a curve buy needs besides the quoted cost: the signature fee and, on a wallet's first buy, the deposits for its
 * position and its token account (165 bytes). `firstBuy` null = not known yet, so only the fee is counted (U-1).
 */
export const buyOverhead = (firstBuy: boolean | null) => SIGNATURE_LAMPORTS + (firstBuy ? rentExempt(POSITION_SIZE) + rentExempt(165) : 0n);

export const BPS = 10_000n;
export const MAX_FEE_BPS = 100;
export const MIN_MIGRATION_RESERVE = 200_000_000n;
export const MIN_POOL_SOL = 100_000_000n;
export const MAX_PROTECTION_SECONDS = 24 * 3600;
export const MAX_START_DELAY = 30 * 24 * 3600;
export const START_SKEW = 600;
export const MIN_LP_LOCK_SECONDS = 24 * 3600;
export const MAX_LP_LOCK_SECONDS = 10 * 365 * 24 * 3600;
export const MAX_TRANCHES = 8;
export const MAX_LOCK_SECONDS = 10 * 365 * 24 * 3600;
/** Migration creates a pool, wraps SOL and burns: it needs more than the default 200k compute units. */
export const MIGRATE_COMPUTE_UNITS = 600_000;

const programId = () => new PublicKey(LAUNCHPAD_PROGRAM_ID);
const enc = new TextEncoder();
const u64le = (x: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt.asUintN(64, x), true); return b; };

export const curvePda = (mint: PublicKey) => PublicKey.findProgramAddressSync([enc.encode("curve"), mint.toBytes()], programId())[0];
export const curveSolVaultPda = (curve: PublicKey) => PublicKey.findProgramAddressSync([enc.encode("curve_sol"), curve.toBytes()], programId())[0];
export const curveTokenVaultPda = (curve: PublicKey) => PublicKey.findProgramAddressSync([enc.encode("curve_tokens"), curve.toBytes()], programId())[0];
export const positionPda = (curve: PublicKey, owner: PublicKey) => PublicKey.findProgramAddressSync([enc.encode("position"), curve.toBytes(), owner.toBytes()], programId())[0];
export const lockPda = (funder: PublicKey, mint: PublicKey, lockId: bigint) =>
  PublicKey.findProgramAddressSync([enc.encode("lock"), funder.toBytes(), mint.toBytes(), u64le(lockId)], programId())[0];
export const lockVaultPda = (lock: PublicKey) => PublicKey.findProgramAddressSync([enc.encode("lock_vault"), lock.toBytes()], programId())[0];

// ------------------------------------------------------------------ math (mirrors curve_math.rs)

export type Reserves = { vs: bigint; vt: bigint; realSol: bigint; realToken: bigint };
export type BuyQuote = { solIn: bigint; tokensOut: bigint; platformFee: bigint; creatorFee: bigint; totalCost: bigint; capped: boolean; after: Reserves };
export type SellQuote = { solOutGross: bigint; platformFee: bigint; creatorFee: bigint; solOutNet: bigint; after: Reserves };
export type MathErr = "overflow" | "zeroAmount" | "soldOut" | "insufficient";
export class CurveMathError extends Error {
  constructor(public readonly kind: MathErr) { super(kind); }
}
const U64_MAX = (1n << 64n) - 1n;
const u64 = (v: bigint) => { if (v < 0n || v > U64_MAX) throw new CurveMathError("overflow"); return v; };
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

export const fee = (amount: bigint, bps: number) => u64((amount * BigInt(bps)) / BPS);

export function tokensForSol(vs: bigint, vt: bigint, sol: bigint) {
  const den = vs + sol;
  if (den === 0n) throw new CurveMathError("overflow");
  return u64((vt * sol) / den);
}
export function solForTokens(vs: bigint, vt: bigint, tokens: bigint) {
  if (tokens >= vt) throw new CurveMathError("soldOut");
  return u64(ceilDiv(vs * tokens, vt - tokens));
}
export const solForSell = (vs: bigint, vt: bigint, tokens: bigint) => u64((vs * tokens) / (vt + tokens));

export function quoteBuy(r: Reserves, maxSol: bigint, platformBps: number, creatorBps: number, solRoom: bigint): BuyQuote {
  if (maxSol === 0n) throw new CurveMathError("zeroAmount");
  if (r.realToken === 0n) throw new CurveMathError("soldOut");
  const feeBps = BigInt(platformBps + creatorBps);
  let budget = u64((maxSol * BPS) / (BPS + feeBps));
  let capped = false;
  if (budget > solRoom) { budget = solRoom; capped = true; }
  let tokens = tokensForSol(r.vs, r.vt, budget);
  let solIn = budget;
  if (tokens >= r.realToken) {
    tokens = r.realToken;
    const need = solForTokens(r.vs, r.vt, tokens);
    solIn = need < budget ? need : budget;
    capped = true;
  }
  if (tokens === 0n || solIn === 0n) throw new CurveMathError("zeroAmount");
  const platformFee = fee(solIn, platformBps);
  const creatorFee = fee(solIn, creatorBps);
  const totalCost = u64(solIn + platformFee + creatorFee);
  if (totalCost > maxSol) throw new CurveMathError("overflow");
  return { solIn, tokensOut: tokens, platformFee, creatorFee, totalCost, capped, after: { vs: u64(r.vs + solIn), vt: u64(r.vt - tokens), realSol: u64(r.realSol + solIn), realToken: r.realToken - tokens } };
}

export function quoteSell(r: Reserves, tokens: bigint, platformBps: number, creatorBps: number): SellQuote {
  if (tokens === 0n) throw new CurveMathError("zeroAmount");
  const gross = solForSell(r.vs, r.vt, tokens);
  if (gross > r.realSol) throw new CurveMathError("insufficient");
  const platformFee = fee(gross, platformBps);
  const creatorFee = fee(gross, creatorBps);
  const net = gross - platformFee - creatorFee;
  if (net < 0n) throw new CurveMathError("overflow");
  if (net === 0n) throw new CurveMathError("zeroAmount");
  return { solOutGross: gross, platformFee, creatorFee, solOutNet: net, after: { vs: r.vs - gross, vt: u64(r.vt + tokens), realSol: r.realSol - gross, realToken: u64(r.realToken + tokens) } };
}

/** SOL per whole token (as a float, for display only). */
export function spotPrice(vs: bigint, vt: bigint, decimals: number) {
  if (vt === 0n) return 0;
  return (Number(vs) / 1e9) / (Number(vt) / 10 ** decimals);
}
export function migrationTokensFor(vs: bigint, vt: bigint, poolSol: bigint) {
  if (vs === 0n) throw new CurveMathError("overflow");
  return u64((poolSol * vt) / vs);
}
export function poolTokens(vs: bigint, vt: bigint, realSol: bigint, reserve: bigint) {
  if (realSol < reserve) throw new CurveMathError("insufficient");
  return migrationTokensFor(vs, vt, realSol - reserve);
}
export function requiredMigrationTokens(vS: bigint, vT: bigint, graduationSol: bigint, reserve: bigint) {
  if (graduationSol <= reserve) throw new CurveMathError("insufficient");
  const vs = vS + graduationSol;
  const vt = ceilDiv(vS * vT, vs);
  const f = ((graduationSol - reserve) * vt) / vs;
  return u64(f + f / 100n + 1n);
}

/** Progress to graduation in basis points (0..10000). */
export const graduationProgressBps = (realSol: bigint, graduationSol: bigint) =>
  graduationSol === 0n ? 0 : Number(((realSol > graduationSol ? graduationSol : realSol) * BPS) / graduationSol);

// ------------------------------------------------------------------ validation (mirrors validate_curve_args)

export type LpMode = "burn" | "lock";
export type CreateCurveArgs = {
  virtualSol: bigint; virtualToken: bigint; curveSupply: bigint; migrationTokens: bigint; graduationSol: bigint; migrationReserve: bigint;
  platformFeeBps: number; creatorFeeBps: number; maxBuySol: bigint; maxSellTokens: bigint; maxWalletTokens: bigint;
  startTs: number; protectionSeconds: number; protectionMaxBuySol: bigint; protectionNoSell: boolean; protectionOneBuyPerSlot: boolean;
  lpMode: LpMode; lpLockSeconds: number;
};

export type CurveArgsError =
  | "feeTooHigh" | "zero" | "supplyAboveVirtual" | "reserveTooSmall" | "graduationTooSmall" | "thresholdBeyondSupply"
  | "migrationTokensTooFew" | "startWindow" | "protectionTooLong" | "lpLockRange" | "math";

/** Same checks the program runs (same order), so the creator sees problems before signing. */
export function validateCurveArgs(a: CreateCurveArgs, now: number): CurveArgsError | null {
  if (a.platformFeeBps > MAX_FEE_BPS || a.creatorFeeBps > MAX_FEE_BPS || a.platformFeeBps < 0 || a.creatorFeeBps < 0) return "feeTooHigh";
  if (a.virtualSol <= 0n || a.curveSupply <= 0n || a.migrationTokens <= 0n) return "zero";
  if (a.virtualToken <= a.curveSupply) return "supplyAboveVirtual";
  if (a.curveSupply + a.migrationTokens > U64_MAX) return "math";
  if (a.migrationReserve < MIN_MIGRATION_RESERVE) return "reserveTooSmall";
  if (a.graduationSol < a.migrationReserve + MIN_POOL_SOL) return "graduationTooSmall";
  try {
    if (tokensForSol(a.virtualSol, a.virtualToken, a.graduationSol) > a.curveSupply) return "thresholdBeyondSupply";
    if (a.migrationTokens < requiredMigrationTokens(a.virtualSol, a.virtualToken, a.graduationSol, a.migrationReserve)) return "migrationTokensTooFew";
  } catch { return "math"; }
  if (a.startTs < now - START_SKEW || a.startTs > now + MAX_START_DELAY) return "startWindow";
  if (a.protectionSeconds < 0 || a.protectionSeconds > MAX_PROTECTION_SECONDS) return "protectionTooLong";
  if (a.lpMode === "lock" && (a.lpLockSeconds < MIN_LP_LOCK_SECONDS || a.lpLockSeconds > MAX_LP_LOCK_SECONDS)) return "lpLockRange";
  return null;
}

/**
 * Curve parameters from a few human inputs. `virtualSol` sets how steep the curve is (a larger value = a flatter
 * price); `sellThroughBps` is the share of `curveSupply` that will have been sold when the threshold is reached
 * (the rest is burned at migration). Solving tokens_for_sol(vs, vt, G) = s · S for vt gives vt = s · S · (vs + G) / G.
 */
export function deriveCurve(p: { curveSupply: bigint; virtualSol: bigint; graduationSol: bigint; migrationReserve: bigint; sellThroughBps: number }) {
  const sold = (p.curveSupply * BigInt(p.sellThroughBps)) / BPS;
  const virtualToken = (sold * (p.virtualSol + p.graduationSol)) / p.graduationSol;
  const migrationTokens = requiredMigrationTokens(p.virtualSol, virtualToken, p.graduationSol, p.migrationReserve);
  return { virtualToken, migrationTokens, soldAtGraduation: tokensForSol(p.virtualSol, virtualToken, p.graduationSol) };
}

// ------------------------------------------------------------------ borsh

class Writer {
  private b: number[] = [];
  u8(x: number) { this.b.push(x & 0xff); return this; }
  u16(x: number) { this.b.push(x & 0xff, (x >> 8) & 0xff); return this; }
  u32(x: number) { this.b.push(x & 0xff, (x >>> 8) & 0xff, (x >>> 16) & 0xff, (x >>> 24) & 0xff); return this; }
  u64(x: bigint) { this.b.push(...u64le(x)); return this; }
  i64(x: number | bigint) { const a = new Uint8Array(8); new DataView(a.buffer).setBigInt64(0, BigInt(x), true); this.b.push(...a); return this; }
  bool(x: boolean) { this.b.push(x ? 1 : 0); return this; }
  key(k: PublicKey) { this.b.push(...k.toBytes()); return this; }
  bytes() { return Uint8Array.from(this.b); }
}
class Reader {
  private dv: DataView;
  constructor(private d: Uint8Array, public o = 8) { this.dv = new DataView(d.buffer, d.byteOffset, d.byteLength); }
  u8() { return this.d[this.o++]; }
  u16() { const v = this.dv.getUint16(this.o, true); this.o += 2; return v; }
  u32() { const v = this.dv.getUint32(this.o, true); this.o += 4; return v; }
  u64() { const v = this.dv.getBigUint64(this.o, true); this.o += 8; return v; }
  i64() { const v = Number(this.dv.getBigInt64(this.o, true)); this.o += 8; return v; }
  bool() { return this.u8() !== 0; }
  key() { const k = new PublicKey(this.d.subarray(this.o, this.o + 32)); this.o += 32; return k; }
}
const hasDisc = (d: Uint8Array, disc: readonly number[]) => d.length >= 8 && disc.every((b, i) => d[i] === b);
function data(disc: readonly number[], body: Uint8Array = new Uint8Array()) {
  const out = new Uint8Array(8 + body.length);
  out.set(disc, 0);
  out.set(body, 8);
  return Buffer.from(out);
}
const m = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });

export function encodeCreateCurveArgs(a: CreateCurveArgs) {
  return new Writer().u64(a.virtualSol).u64(a.virtualToken).u64(a.curveSupply).u64(a.migrationTokens).u64(a.graduationSol).u64(a.migrationReserve)
    .u16(a.platformFeeBps).u16(a.creatorFeeBps).u64(a.maxBuySol).u64(a.maxSellTokens).u64(a.maxWalletTokens)
    .i64(a.startTs).i64(a.protectionSeconds).u64(a.protectionMaxBuySol).bool(a.protectionNoSell).bool(a.protectionOneBuyPerSlot)
    .u8(a.lpMode === "burn" ? 0 : 1).i64(a.lpLockSeconds).bytes();
}

// ------------------------------------------------------------------ accounts

export type CurveStatus = "trading" | "graduated" | "migrated";
const STATUS: CurveStatus[] = ["trading", "graduated", "migrated"];
export type CurveState = {
  address: PublicKey; creator: PublicKey; mint: PublicKey; platformTreasury: PublicKey; cpmmProgram: PublicKey; ammConfig: PublicKey;
  virtualSol: bigint; virtualToken: bigint; vs: bigint; vt: bigint; realSol: bigint; realToken: bigint;
  curveSupply: bigint; migrationTokens: bigint; graduationSol: bigint; migrationReserve: bigint;
  platformFeeBps: number; creatorFeeBps: number; maxBuySol: bigint; maxSellTokens: bigint; maxWalletTokens: bigint;
  startTs: number; protectionEndTs: number; protectionMaxBuySol: bigint; protectionNoSell: boolean; protectionOneBuyPerSlot: boolean;
  lpMode: LpMode; lpLockSeconds: number; status: CurveStatus; createdTs: number; graduatedTs: number; migratedTs: number;
  pool: PublicKey; lpMint: PublicKey; lpAmount: bigint; lpUnlockTs: number; lpWithdrawn: boolean;
  poolSol: bigint; poolTokens: bigint; burnedTokens: bigint; buys: bigint; sells: bigint; volumeSol: bigint;
};

export function decodeCurve(address: PublicKey, d: Uint8Array): CurveState | null {
  if (d.length < CURVE_SIZE || !hasDisc(d, CURVE_ACCOUNT.Curve)) return null;
  const r = new Reader(d);
  const s = {
    address, creator: r.key(), mint: r.key(), platformTreasury: r.key(), cpmmProgram: r.key(), ammConfig: r.key(),
    virtualSol: r.u64(), virtualToken: r.u64(), vs: r.u64(), vt: r.u64(), realSol: r.u64(), realToken: r.u64(),
    curveSupply: r.u64(), migrationTokens: r.u64(), graduationSol: r.u64(), migrationReserve: r.u64(),
    platformFeeBps: r.u16(), creatorFeeBps: r.u16(), maxBuySol: r.u64(), maxSellTokens: r.u64(), maxWalletTokens: r.u64(),
    startTs: r.i64(), protectionEndTs: r.i64(), protectionMaxBuySol: r.u64(), protectionNoSell: r.bool(), protectionOneBuyPerSlot: r.bool(),
    lpMode: (r.u8() === 0 ? "burn" : "lock") as LpMode, lpLockSeconds: r.i64(), status: STATUS[r.u8()] ?? "trading",
    createdTs: r.i64(), graduatedTs: r.i64(), migratedTs: r.i64(), pool: r.key(), lpMint: r.key(), lpAmount: r.u64(), lpUnlockTs: r.i64(), lpWithdrawn: r.bool(),
    poolSol: r.u64(), poolTokens: r.u64(), burnedTokens: r.u64(), buys: r.u64(), sells: r.u64(), volumeSol: r.u64(),
  };
  return s;
}
export const curveReserves = (c: Pick<CurveState, "vs" | "vt" | "realSol" | "realToken">): Reserves => ({ vs: c.vs, vt: c.vt, realSol: c.realSol, realToken: c.realToken });

export type PositionState = { curve: PublicKey; owner: PublicKey; solSpent: bigint; solReceived: bigint; tokensBought: bigint; tokensSold: bigint; protectionSol: bigint; lastBuySlot: bigint; buys: number; sells: number };
export function decodePosition(d: Uint8Array): PositionState | null {
  if (d.length < POSITION_SIZE || !hasDisc(d, CURVE_ACCOUNT.Position)) return null;
  const r = new Reader(d);
  return { curve: r.key(), owner: r.key(), solSpent: r.u64(), solReceived: r.u64(), tokensBought: r.u64(), tokensSold: r.u64(), protectionSol: r.u64(), lastBuySlot: r.u64(), buys: r.u32(), sells: r.u32() };
}

export type LockCategory = "liquidity" | "team" | "creator" | "investor" | "treasury" | "other";
export const LOCK_CATEGORIES: LockCategory[] = ["liquidity", "team", "creator", "investor", "treasury", "other"];
export type TokenLockState = {
  address: PublicKey; funder: PublicKey; beneficiary: PublicKey; mint: PublicKey; lockId: bigint; category: LockCategory; total: bigint; claimed: bigint;
  startTs: number; cliffTs: number; endTs: number; tranches: { ts: number; amount: bigint }[]; createdTs: number;
};
export function decodeTokenLock(address: PublicKey, d: Uint8Array): TokenLockState | null {
  if (d.length < TOKEN_LOCK_SIZE || !hasDisc(d, CURVE_ACCOUNT.TokenLock)) return null;
  const r = new Reader(d);
  const funder = r.key(), beneficiary = r.key(), mint = r.key(), lockId = r.u64(), category = LOCK_CATEGORIES[r.u8()] ?? "other";
  const total = r.u64(), claimed = r.u64(), startTs = r.i64(), cliffTs = r.i64(), endTs = r.i64(), count = r.u8();
  const ts = Array.from({ length: MAX_TRANCHES }, () => r.i64());
  const amounts = Array.from({ length: MAX_TRANCHES }, () => r.u64());
  const createdTs = r.i64();
  const tranches = ts.slice(0, Math.min(count, MAX_TRANCHES)).map((t, i) => ({ ts: t, amount: amounts[i] }));
  return { address, funder, beneficiary, mint, lockId, category, total, claimed, startTs, cliffTs, endTs, tranches, createdTs };
}

/** Mirrors locker::vested_at. */
export function vestedAt(l: Pick<TokenLockState, "total" | "startTs" | "cliffTs" | "endTs" | "tranches">, now: number) {
  if (l.tranches.length) return l.tranches.filter((t) => t.ts <= now).reduce((s, t) => s + t.amount, 0n);
  if (now < l.cliffTs) return 0n;
  if (now >= l.endTs || l.endTs === l.startTs) return l.total;
  return (l.total * BigInt(now - l.startTs)) / BigInt(l.endTs - l.startTs);
}

export type CreateLockArgs = { lockId: bigint; category: LockCategory; beneficiary: PublicKey; total: bigint; startTs: number; cliffTs: number; endTs: number; tranches: { ts: number; amount: bigint }[] };
export type LockArgsError = "zero" | "beneficiary" | "schedule" | "tooLong" | "tranches";
/** Days typed in the lock form. An empty field is not "today": a lock cannot be undone, so the form asks for the number (BUG-072). */
export const lockDays = (v: string) => (v.trim() ? Number(v) : NaN);
/** Mirrors locker::validate_lock_args. */
export function validateLockArgs(a: CreateLockArgs, now: number): LockArgsError | null {
  if (a.total <= 0n) return "zero";
  if (a.beneficiary.equals(PublicKey.default)) return "beneficiary";
  if (!a.tranches.length) {
    if (!(a.startTs <= a.cliffTs && a.cliffTs <= a.endTs)) return "schedule";
    if (!(a.endTs > now)) return "schedule";
    if (a.endTs - now > MAX_LOCK_SECONDS) return "tooLong";
    if (a.startTs < now - 365 * 24 * 3600) return "schedule";
    return null;
  }
  if (a.tranches.length > MAX_TRANCHES) return "tranches";
  let sum = 0n;
  let prev = -Infinity;
  for (const t of a.tranches) {
    if (!(t.ts > prev) || t.amount <= 0n) return "tranches";
    prev = t.ts;
    sum += t.amount;
  }
  if (sum !== a.total) return "tranches";
  if (!(prev > now)) return "schedule";
  if (prev - now > MAX_LOCK_SECONDS) return "tooLong";
  return null;
}

export function encodeCreateLockArgs(a: CreateLockArgs) {
  const w = new Writer().u64(a.lockId).u8(LOCK_CATEGORIES.indexOf(a.category)).key(a.beneficiary).u64(a.total).i64(a.startTs).i64(a.cliffTs).i64(a.endTs).u32(a.tranches.length);
  for (const t of a.tranches) w.i64(t.ts).u64(t.amount);
  return w.bytes();
}

// ------------------------------------------------------------------ instruction builders

/** PLATFORM_TREASURY of the program (curve.rs), the only fee address it accepts. A unit test keeps the two equal. */
export const PLATFORM_TREASURY = new PublicKey("DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5");

export function buildCreateCurve(a: { creator: PublicKey; mint: PublicKey; network: CpmmNetwork; ammConfig: PublicKey; args: CreateCurveArgs }) {
  const curve = curvePda(a.mint);
  const ix = new TransactionInstruction({
    programId: programId(),
    keys: [
      m(a.creator, true, true), m(curve, true), m(a.mint), m(curveTokenVaultPda(curve), true), m(curveSolVaultPda(curve), true),
      m(getAssociatedTokenAddressSync(a.mint, a.creator), true), m(PLATFORM_TREASURY), m(CPMM[a.network].programId), m(a.ammConfig),
      m(TOKEN_PROGRAM_ID), m(SystemProgram.programId),
    ],
    data: data(CURVE_IX.create_curve, encodeCreateCurveArgs(a.args)),
  });
  return { curve, ixs: [ix] };
}

function tradeKeys(trader: PublicKey, c: Pick<CurveState, "address" | "mint" | "platformTreasury" | "creator">) {
  return [
    m(trader, true, true), m(c.address, true), m(c.mint), m(curveSolVaultPda(c.address), true), m(curveTokenVaultPda(c.address), true),
    m(getAssociatedTokenAddressSync(c.mint, trader), true), m(positionPda(c.address, trader), true), m(c.platformTreasury, true), m(c.creator, true),
    m(TOKEN_PROGRAM_ID), m(ASSOCIATED_TOKEN_PROGRAM_ID), m(SystemProgram.programId),
  ];
}
export function buildBuy(a: { trader: PublicKey; curve: Pick<CurveState, "address" | "mint" | "platformTreasury" | "creator">; maxSol: bigint; minTokensOut: bigint }) {
  return [new TransactionInstruction({ programId: programId(), keys: tradeKeys(a.trader, a.curve), data: data(CURVE_IX.curve_buy, new Writer().u64(a.maxSol).u64(a.minTokensOut).bytes()) })];
}
export function buildSell(a: { trader: PublicKey; curve: Pick<CurveState, "address" | "mint" | "platformTreasury" | "creator">; tokensIn: bigint; minSolOut: bigint }) {
  return [new TransactionInstruction({ programId: programId(), keys: tradeKeys(a.trader, a.curve), data: data(CURVE_IX.curve_sell, new Writer().u64(a.tokensIn).u64(a.minSolOut).bytes()) })];
}

/** Minimum output after slippage (bps), rounded down. */
export const withSlippage = (amount: bigint, slippageBps: number) => (amount * (BPS - BigInt(slippageBps))) / BPS;

type MigrateCurve = Pick<CurveState, "address" | "mint" | "cpmmProgram" | "ammConfig">;
const cpmmNet = (c: Pick<CurveState, "cpmmProgram">): CpmmNetwork => (c.cpmmProgram.equals(CPMM.mainnet.programId) ? "mainnet" : "devnet");

/** The canonical CPMM pool address for a curve (config + both mints). Anyone can open a pool there first. */
export function canonicalPool(c: MigrateCurve) {
  const [m0, m1] = sortMints(c.mint, NATIVE_MINT);
  return cpmmPoolAddress(c.ammConfig, m0, m1, cpmmNet(c));
}

/**
 * Where the migration puts the pool: the canonical address while it is free (`null`: nothing extra to sign), or a fresh
 * keypair that must sign the migration once someone else has opened a pool at the canonical address (the program and
 * Raydium both accept that). `canonicalInUse` is whether an account exists at `canonicalPool(curve)`.
 */
export const migrationPoolSigner = (canonicalInUse: boolean) => (canonicalInUse ? Keypair.generate() : null);

export function migrationAccounts(c: MigrateCurve, poolOverride?: PublicKey) {
  const net = cpmmNet(c);
  const [m0, m1] = sortMints(c.mint, NATIVE_MINT);
  const pool = poolOverride ?? cpmmPoolAddress(c.ammConfig, m0, m1, net);
  const lpMint = cpmmLpMint(pool, net);
  const solVault = curveSolVaultPda(c.address);
  return {
    net, pool, lpMint, solVault, m0, m1,
    vaultTokenAta: getAssociatedTokenAddressSync(c.mint, solVault, true),
    vaultWsolAta: getAssociatedTokenAddressSync(NATIVE_MINT, solVault, true),
    vaultLpAta: getAssociatedTokenAddressSync(lpMint, solVault, true),
    authority: cpmmAuthority(net), vault0: cpmmVault(pool, m0, net), vault1: cpmmVault(pool, m1, net), observation: cpmmObservation(pool, net),
    createPoolFee: CPMM[net].createPoolFeeAccount,
  };
}

/**
 * Permissionless: anyone (a user or the cron) may move a graduated curve into its Raydium CPMM pool.
 * `pool`: a fresh address (from `migrationPoolSigner`) when the canonical one is taken; that keypair must sign too.
 */
export function buildMigrate(a: { payer: PublicKey; curve: Pick<CurveState, "address" | "mint" | "cpmmProgram" | "ammConfig" | "creator">; pool?: PublicKey }) {
  const c = a.curve;
  const x = migrationAccounts(c, a.pool);
  const poolSigns = !!a.pool && !a.pool.equals(canonicalPool(c));
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units: MIGRATE_COMPUTE_UNITS }),
    new TransactionInstruction({
      programId: programId(),
      keys: [
        m(a.payer, true, true), m(c.address, true), m(c.mint, true), m(NATIVE_MINT), m(x.solVault, true), m(curveTokenVaultPda(c.address), true),
        m(x.vaultTokenAta, true), m(x.vaultWsolAta, true), m(x.vaultLpAta, true), m(c.creator, true), m(c.cpmmProgram), m(c.ammConfig), m(x.authority),
        { pubkey: x.pool, isSigner: poolSigns, isWritable: true }, m(x.lpMint, true), m(x.vault0, true), m(x.vault1, true), m(x.createPoolFee, true), m(x.observation, true),
        m(TOKEN_PROGRAM_ID), m(ASSOCIATED_TOKEN_PROGRAM_ID), m(SystemProgram.programId), m(SYSVAR_RENT_PUBKEY),
      ],
      data: data(CURVE_IX.migrate),
    }),
  ];
}

export function buildWithdrawLp(a: { creator: PublicKey; curve: Pick<CurveState, "address" | "lpMint"> }) {
  const solVault = curveSolVaultPda(a.curve.address);
  return [new TransactionInstruction({
    programId: programId(),
    keys: [
      m(a.creator, true, true), m(a.curve.address, true), m(a.curve.lpMint), m(solVault), m(getAssociatedTokenAddressSync(a.curve.lpMint, solVault, true), true),
      m(getAssociatedTokenAddressSync(a.curve.lpMint, a.creator), true), m(TOKEN_PROGRAM_ID), m(ASSOCIATED_TOKEN_PROGRAM_ID), m(SystemProgram.programId),
    ],
    data: data(CURVE_IX.withdraw_lp),
  })];
}

export function buildCreateLock(a: { funder: PublicKey; mint: PublicKey; tokenProgram: PublicKey; args: CreateLockArgs }) {
  const lock = lockPda(a.funder, a.mint, a.args.lockId);
  return {
    lock,
    ixs: [new TransactionInstruction({
      programId: programId(),
      keys: [
        m(a.funder, true, true), m(lock, true), m(a.mint), m(lockVaultPda(lock), true),
        m(getAssociatedTokenAddressSync(a.mint, a.funder, false, a.tokenProgram), true), m(a.tokenProgram), m(SystemProgram.programId),
      ],
      data: data(CURVE_IX.create_lock, encodeCreateLockArgs(a.args)),
    })],
  };
}

export function buildClaimLock(a: { beneficiary: PublicKey; lock: Pick<TokenLockState, "address" | "mint">; tokenProgram: PublicKey }) {
  return [
    createAssociatedTokenAccountIdempotentInstruction(a.beneficiary, getAssociatedTokenAddressSync(a.lock.mint, a.beneficiary, false, a.tokenProgram), a.beneficiary, a.lock.mint, a.tokenProgram),
    new TransactionInstruction({
      programId: programId(),
      keys: [
        m(a.beneficiary, true, true), m(a.lock.address, true), m(a.lock.mint), m(lockVaultPda(a.lock.address), true),
        m(getAssociatedTokenAddressSync(a.lock.mint, a.beneficiary, false, a.tokenProgram), true), m(a.tokenProgram), m(ASSOCIATED_TOKEN_PROGRAM_ID), m(SystemProgram.programId),
      ],
      data: data(CURVE_IX.claim_lock),
    }),
  ];
}

// ------------------------------------------------------------------ events

export type CurveEvent =
  | { kind: "CurveCreated"; curve: string; creator: string; mint: string; virtualSol: bigint; virtualToken: bigint; curveSupply: bigint; migrationTokens: bigint; graduationSol: bigint; platformFeeBps: number; creatorFeeBps: number; startTs: number; protectionEndTs: number; lpMode: LpMode; lpLockSeconds: number }
  | { kind: "Traded"; curve: string; trader: string; isBuy: boolean; solAmount: bigint; tokenAmount: bigint; platformFee: bigint; creatorFee: bigint; vs: bigint; vt: bigint; realSol: bigint; realToken: bigint; ts: number }
  | { kind: "CurveGraduated"; curve: string; realSol: bigint; realToken: bigint; ts: number }
  | { kind: "CurveMigrated"; curve: string; pool: string; lpMint: string; lpAmount: bigint; lpBurned: boolean; lpUnlockTs: number; poolSol: bigint; poolTokens: bigint; burnedTokens: bigint; reserveReturned: bigint; ts: number }
  | { kind: "LpWithdrawn"; curve: string; creator: string; amount: bigint; ts: number }
  | { kind: "LockCreated"; lock: string; funder: string; beneficiary: string; mint: string; category: LockCategory; total: bigint; startTs: number; cliffTs: number; endTs: number; trancheCount: number }
  | { kind: "LockClaimed"; lock: string; beneficiary: string; amount: bigint; totalClaimed: bigint; ts: number };

export function decodeEvent(d: Uint8Array): CurveEvent | null {
  const r = new Reader(d);
  const k = () => r.key().toBase58();
  try {
    if (hasDisc(d, CURVE_EVENT.CurveCreated)) return { kind: "CurveCreated", curve: k(), creator: k(), mint: k(), virtualSol: r.u64(), virtualToken: r.u64(), curveSupply: r.u64(), migrationTokens: r.u64(), graduationSol: r.u64(), platformFeeBps: r.u16(), creatorFeeBps: r.u16(), startTs: r.i64(), protectionEndTs: r.i64(), lpMode: r.u8() === 0 ? "burn" : "lock", lpLockSeconds: r.i64() };
    if (hasDisc(d, CURVE_EVENT.Traded)) return { kind: "Traded", curve: k(), trader: k(), isBuy: r.bool(), solAmount: r.u64(), tokenAmount: r.u64(), platformFee: r.u64(), creatorFee: r.u64(), vs: r.u64(), vt: r.u64(), realSol: r.u64(), realToken: r.u64(), ts: r.i64() };
    if (hasDisc(d, CURVE_EVENT.CurveGraduated)) return { kind: "CurveGraduated", curve: k(), realSol: r.u64(), realToken: r.u64(), ts: r.i64() };
    if (hasDisc(d, CURVE_EVENT.CurveMigrated)) return { kind: "CurveMigrated", curve: k(), pool: k(), lpMint: k(), lpAmount: r.u64(), lpBurned: r.bool(), lpUnlockTs: r.i64(), poolSol: r.u64(), poolTokens: r.u64(), burnedTokens: r.u64(), reserveReturned: r.u64(), ts: r.i64() };
    if (hasDisc(d, CURVE_EVENT.LpWithdrawn)) return { kind: "LpWithdrawn", curve: k(), creator: k(), amount: r.u64(), ts: r.i64() };
    if (hasDisc(d, CURVE_EVENT.LockCreated)) return { kind: "LockCreated", lock: k(), funder: k(), beneficiary: k(), mint: k(), category: LOCK_CATEGORIES[r.u8()] ?? "other", total: r.u64(), startTs: r.i64(), cliffTs: r.i64(), endTs: r.i64(), trancheCount: r.u8() };
    if (hasDisc(d, CURVE_EVENT.LockClaimed)) return { kind: "LockClaimed", lock: k(), beneficiary: k(), amount: r.u64(), totalClaimed: r.u64(), ts: r.i64() };
  } catch { return null; }
  return null;
}

/**
 * Events emitted by OUR program in a transaction's logs. Anchor's `emit!` writes "Program data: <base64>"; only lines
 * written while our program is the innermost one running count, so another program cannot forge our events.
 */
export function parseEventsFromLogs(logs: readonly string[], program = LAUNCHPAD_PROGRAM_ID): CurveEvent[] {
  const stack: string[] = [];
  const out: CurveEvent[] = [];
  for (const line of logs) {
    const invoke = /^Program (\w+) invoke \[\d+\]$/.exec(line);
    if (invoke) { stack.push(invoke[1]); continue; }
    if (/^Program \w+ (success|failed)/.test(line)) { stack.pop(); continue; }
    if (line.startsWith("Program data: ") && stack[stack.length - 1] === program) {
      try {
        const e = decodeEvent(Uint8Array.from(Buffer.from(line.slice(14), "base64")));
        if (e) out.push(e);
      } catch { /* not ours */ }
    }
  }
  return out;
}

// ------------------------------------------------------------------ errors

export const CURVE_ERRORS = [
  "InvalidCurveParams", "FeeTooHigh", "MintNotFixed", "TradingNotStarted", "NotTrading", "ZeroAmount", "Slippage", "MaxBuyExceeded",
  "MaxSellExceeded", "ProtectionWalletLimit", "MaxWalletExceeded", "OneBuyPerSlot", "SellLocked", "InsufficientReserves", "SoldOut",
  "NotGraduated", "AlreadyMigrated", "WrongAmm", "WrongPoolAccounts", "StillLocked", "LiquidityBurned", "CurveMath", "InvalidSchedule",
  "NothingToClaim", "TransferFeeNotSupported", "NotBeneficiary", "WrongTreasury",
] as const;
export type CurveErrorName = (typeof CURVE_ERRORS)[number];
/** Program error name from a simulation/transaction error message ({"Custom":7006} → "Slippage"). */
export function curveErrorFrom(message: string): CurveErrorName | null {
  const mm = /"Custom":(\d+)/.exec(message) ?? /custom program error: 0x([0-9a-f]+)/i.exec(message);
  if (!mm) return null;
  const code = mm[0].includes("0x") ? parseInt(mm[1], 16) : Number(mm[1]);
  return code >= 7000 && code < 7000 + CURVE_ERRORS.length ? CURVE_ERRORS[code - 7000] : null;
}

/** JSON-safe view (bigints and keys as strings) for API responses. */
export function serializeCurve(s: CurveState) {
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v instanceof PublicKey ? v.toBase58() : typeof v === "bigint" ? v.toString() : v])) as Record<keyof CurveState, string | number | boolean>;
}
export type CurveJson = ReturnType<typeof serializeCurve>;
export function parseCurveJson(j: Record<string, unknown>): CurveState {
  const keys = new Set(["address", "creator", "mint", "platformTreasury", "cpmmProgram", "ammConfig", "pool", "lpMint"]);
  const nums = new Set(["platformFeeBps", "creatorFeeBps", "startTs", "protectionEndTs", "lpLockSeconds", "createdTs", "graduatedTs", "migratedTs", "lpUnlockTs"]);
  const other = new Set(["protectionNoSell", "protectionOneBuyPerSlot", "lpMode", "status", "lpWithdrawn"]);
  return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, keys.has(k) ? new PublicKey(String(v)) : nums.has(k) || other.has(k) ? v : BigInt(String(v))])) as unknown as CurveState;
}
