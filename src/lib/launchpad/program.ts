/**
 * Client for the ozran-launchpad sale program (programs/ozran-launchpad). Pure: no network calls, usable in the
 * browser and on the server. Layouts and instruction data mirror the Anchor program byte for byte; the
 * discriminators are sha256("global:<ix>")[0..8] and sha256("account:<Type>")[0..8].
 *
 * Contributions are in SOL: the builders wrap SOL into the contributor's wSOL account right before `contribute`
 * and unwrap what is left afterwards, so users only ever see SOL.
 */
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID, NATIVE_MINT, TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction, createSyncNativeInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";

export const LAUNCHPAD_PROGRAM_ID = process.env.NEXT_PUBLIC_LAUNCHPAD_PROGRAM_ID || "9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3";
/** Mainnet sales stay off until the program has an independent audit; flipping this is an explicit owner decision. */
export const LAUNCHPAD_MAINNET_ENABLED = process.env.NEXT_PUBLIC_LAUNCHPAD_MAINNET === "true";

export const IX = {
  initialize_sale: [208, 103, 34, 154, 179, 6, 125, 208],
  contribute: [82, 33, 68, 131, 32, 0, 205, 95],
  finalize: [171, 61, 218, 56, 127, 115, 12, 217],
  claim: [62, 198, 214, 193, 213, 159, 108, 210],
  refund: [2, 96, 183, 251, 63, 208, 46, 46],
  cancel: [232, 219, 223, 41, 219, 236, 220, 190],
  reclaim_deposit: [222, 204, 95, 219, 219, 250, 177, 33],
  set_paused: [91, 60, 125, 192, 176, 225, 166, 218],
  renounce_guardian: [140, 197, 9, 132, 169, 129, 113, 35],
  sweep: [40, 23, 234, 175, 14, 61, 154, 177],
  close_contribution: [212, 162, 137, 29, 10, 95, 186, 129],
} as const;
export const SALE_DISCRIMINATOR = [202, 64, 232, 171, 178, 172, 34, 183];
/** 8-byte discriminator + Sale::INIT_SPACE. */
// keys (creator, mints, treasury), sale_id, 6 amounts, 2 times, tge_bps, cliff+vesting, deposited+raised, contributors,
// finalized, finalized_ts, cancelled+reclaimed, 3 bumps, guardian, paused, 3 totals
export const SALE_SIZE = 8 + 32 * 4 + 8 + 8 * 6 + 8 * 2 + 2 + 8 * 2 + 8 * 2 + 4 + 1 + 8 + 2 + 3 + 32 + 1 + 8 * 3;
export const CONTRIBUTION_DISCRIMINATOR = [182, 187, 14, 111, 72, 167, 242, 212];
export const BPS = 10_000n;
export const MAX_SALE_SECONDS = 90 * 24 * 3600;
export const MAX_VESTING_SECONDS = 4 * 365 * 24 * 3600;
/** start_ts may be at most this far in the past when the sale is created (clock skew allowance). */
export const MAX_START_SKEW_SECONDS = 600;

const programId = () => new PublicKey(LAUNCHPAD_PROGRAM_ID);
const enc = new TextEncoder();

export function salePda(creator: PublicKey, saleId: bigint) {
  const id = new Uint8Array(8);
  new DataView(id.buffer).setBigUint64(0, saleId, true);
  return PublicKey.findProgramAddressSync([enc.encode("sale"), creator.toBytes(), id], programId())[0];
}
export const tokenVaultPda = (sale: PublicKey) => PublicKey.findProgramAddressSync([enc.encode("token_vault"), sale.toBytes()], programId())[0];
export const quoteVaultPda = (sale: PublicKey) => PublicKey.findProgramAddressSync([enc.encode("quote_vault"), sale.toBytes()], programId())[0];
export const contributionPda = (sale: PublicKey, contributor: PublicKey) =>
  PublicKey.findProgramAddressSync([enc.encode("contribution"), sale.toBytes(), contributor.toBytes()], programId())[0];

// ------------------------------------------------------------------ math (mirrors programs/ozran-launchpad/src/math.rs)

export function tokensFor(quote: bigint, rateNum: bigint, rateDen: bigint) {
  return rateDen === 0n ? 0n : (quote * rateNum) / rateDen;
}

export function vested(entitlement: bigint, tgeBps: number, finalizedTs: number, cliffSeconds: number, vestingSeconds: number, now: number) {
  const tge = (entitlement * BigInt(tgeBps)) / BPS;
  if (now < finalizedTs) return 0n;
  const rest = entitlement - tge;
  const vestStart = finalizedTs + cliffSeconds;
  if (now < vestStart) return tge;
  if (vestingSeconds === 0) return entitlement;
  const elapsed = Math.min(now - vestStart, vestingSeconds);
  return tge + (rest * BigInt(elapsed)) / BigInt(vestingSeconds);
}

export type SaleParams = {
  rateNum: bigint; rateDen: bigint; softCap: bigint; hardCap: bigint; minContribution: bigint; maxPerWallet: bigint;
  startTs: number; endTs: number; tgeBps: number; cliffSeconds: number; vestingSeconds: number;
};

/** Same checks the program runs, so the creator sees problems before signing. Returns an error key or null. */
export function validateParams(p: SaleParams, now: number): string | null {
  if (p.rateNum <= 0n || p.rateDen <= 0n) return "price";
  if (p.hardCap <= 0n || p.softCap > p.hardCap) return "caps";
  if (p.minContribution <= 0n || p.minContribution > p.maxPerWallet || p.maxPerWallet > p.hardCap) return "limits";
  if (!(p.endTs > p.startTs && p.endTs > now) || p.endTs - p.startTs > MAX_SALE_SECONDS) return "schedule";
  if (!(p.startTs >= now - MAX_START_SKEW_SECONDS)) return "schedule";
  // Written so that NaN (letters in a number field) is refused too: on the chain it would become 0 % at the start.
  if (!(p.tgeBps >= 0 && p.tgeBps <= 10_000 && p.cliffSeconds >= 0 && p.vestingSeconds >= 0 && p.cliffSeconds + p.vestingSeconds <= MAX_VESTING_SECONDS)) return "vesting";
  if (p.tgeBps !== 10_000 && p.vestingSeconds === 0 && p.cliffSeconds === 0) return "vesting";
  if (tokensFor(p.minContribution, p.rateNum, p.rateDen) <= 0n) return "price";
  if (tokensFor(p.hardCap, p.rateNum, p.rateDen) > 0xffff_ffff_ffff_ffffn) return "price";
  return null;
}

// ------------------------------------------------------------------ account decoding

class Reader {
  private o = 0;
  private v: DataView;
  constructor(private d: Uint8Array) { this.v = new DataView(d.buffer, d.byteOffset, d.byteLength); }
  key() { const k = new PublicKey(this.d.subarray(this.o, this.o + 32)); this.o += 32; return k; }
  u64() { const x = this.v.getBigUint64(this.o, true); this.o += 8; return x; }
  i64() { const x = Number(this.v.getBigInt64(this.o, true)); this.o += 8; return x; }
  u32() { const x = this.v.getUint32(this.o, true); this.o += 4; return x; }
  u16() { const x = this.v.getUint16(this.o, true); this.o += 2; return x; }
  u8() { return this.d[this.o++]; }
  bool() { return this.u8() !== 0; }
  skip(n: number) { this.o += n; }
}

const hasDisc = (d: Uint8Array, disc: number[]) => d.length >= 8 && disc.every((b, i) => d[i] === b);

export type SaleState = {
  address: PublicKey; creator: PublicKey; saleId: bigint; tokenMint: PublicKey; quoteMint: PublicKey; treasury: PublicKey;
  rateNum: bigint; rateDen: bigint; softCap: bigint; hardCap: bigint; minContribution: bigint; maxPerWallet: bigint;
  startTs: number; endTs: number; tgeBps: number; cliffSeconds: number; vestingSeconds: number;
  tokensDeposited: bigint; totalRaised: bigint; contributors: number; finalized: boolean; finalizedTs: number;
  cancelled: boolean; depositReclaimed: boolean;
  /** Key that may pause contributions (only that); null when the sale has none. */
  guardian: PublicKey | null; paused: boolean;
  totalEntitled: bigint; totalClaimed: bigint; totalRefunded: bigint;
};

export function decodeSale(address: PublicKey, d: Uint8Array): SaleState | null {
  if (!hasDisc(d, SALE_DISCRIMINATOR)) return null;
  // Sales created by the first program version are shorter (no guardian or totals); this version cannot read them.
  if (d.length < SALE_SIZE) return null;
  const r = new Reader(d.subarray(8));
  const head = {
    address, creator: r.key(), saleId: r.u64(), tokenMint: r.key(), quoteMint: r.key(), treasury: r.key(),
    rateNum: r.u64(), rateDen: r.u64(), softCap: r.u64(), hardCap: r.u64(), minContribution: r.u64(), maxPerWallet: r.u64(),
    startTs: r.i64(), endTs: r.i64(), tgeBps: r.u16(), cliffSeconds: r.i64(), vestingSeconds: r.i64(),
    tokensDeposited: r.u64(), totalRaised: r.u64(), contributors: r.u32(), finalized: r.bool(), finalizedTs: r.i64(),
    cancelled: r.bool(), depositReclaimed: r.bool(),
  };
  r.skip(3); // bump, token_vault_bump, quote_vault_bump
  const guardian = r.key();
  return {
    ...head, guardian: guardian.equals(PublicKey.default) ? null : guardian,
    paused: r.bool(), totalEntitled: r.u64(), totalClaimed: r.u64(), totalRefunded: r.u64(),
  };
}

export type ContributionState = { sale: PublicKey; contributor: PublicKey; amount: bigint; claimed: bigint; refunded: boolean };
export function decodeContribution(d: Uint8Array): ContributionState | null {
  if (!hasDisc(d, CONTRIBUTION_DISCRIMINATOR)) return null;
  const r = new Reader(d.subarray(8));
  return { sale: r.key(), contributor: r.key(), amount: r.u64(), claimed: r.u64(), refunded: r.bool() };
}

export type SalePhase = "upcoming" | "live" | "soldOut" | "succeeded" | "failed" | "cancelled" | "finalized";
export function salePhase(s: Pick<SaleState, "cancelled" | "finalized" | "startTs" | "endTs" | "totalRaised" | "hardCap" | "softCap">, now: number): SalePhase {
  if (s.finalized) return "finalized";
  if (s.cancelled) return "cancelled";
  if (s.totalRaised === s.hardCap) return "soldOut";
  if (now < s.startTs) return "upcoming";
  if (now < s.endTs) return "live";
  return s.totalRaised >= s.softCap ? "succeeded" : "failed";
}
export const canFinalize = (p: SalePhase) => p === "succeeded" || p === "soldOut";
export const canRefund = (p: SalePhase) => p === "failed" || p === "cancelled";
/** The program refuses cancellation once the soft cap is reached, after the end, or after finalisation. */
export const canCancel = (s: Pick<SaleState, "cancelled" | "finalized" | "endTs" | "totalRaised" | "softCap">, now: number) =>
  !s.finalized && !s.cancelled && now < s.endTs && (s.totalRaised === 0n || s.totalRaised < s.softCap);
/** Mirrors Sale::tokens_owed / quote_owed in the program: what a sweep could move right now. */
export function sweepable(s: SaleState, tokenVault: bigint, quoteVault: bigint, now: number) {
  const phase = salePhase(s, now);
  const failed = phase === "failed" || phase === "cancelled";
  if (!s.finalized && !failed) return null;
  const tokenOwed = s.finalized ? s.totalEntitled - s.totalClaimed : s.depositReclaimed ? 0n : tokenVault;
  const quoteOwed = s.finalized ? 0n : s.totalRaised - s.totalRefunded;
  const tokens = tokenVault > tokenOwed ? tokenVault - tokenOwed : 0n;
  const quote = quoteVault > quoteOwed ? quoteVault - quoteOwed : 0n;
  return { tokens, quote };
}

// ------------------------------------------------------------------ instruction builders

function data(disc: readonly number[], body: Uint8Array = new Uint8Array()) {
  const out = new Uint8Array(8 + body.length);
  out.set(disc, 0);
  out.set(body, 8);
  return Buffer.from(out);
}
class Writer {
  private b: number[] = [];
  u64(x: bigint) { const a = new Uint8Array(8); new DataView(a.buffer).setBigUint64(0, BigInt.asUintN(64, x), true); this.b.push(...a); return this; }
  i64(x: number) { const a = new Uint8Array(8); new DataView(a.buffer).setBigInt64(0, BigInt(Math.trunc(x)), true); this.b.push(...a); return this; }
  u16(x: number) { this.b.push(x & 0xff, (x >> 8) & 0xff); return this; }
  bool(x: boolean) { this.b.push(x ? 1 : 0); return this; }
  optKey(k: PublicKey | null | undefined) { if (k) this.b.push(1, ...k.toBytes()); else this.b.push(0); return this; }
  bytes() { return Uint8Array.from(this.b); }
}
const m = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });

/** Creates the sale and deposits tokens_for(hard_cap) sale tokens. Quote is SOL (wSOL). */
export function buildInitializeSale(a: { creator: PublicKey; tokenMint: PublicKey; treasury: PublicKey; saleId: bigint; params: SaleParams; guardian?: PublicKey | null }) {
  const sale = salePda(a.creator, a.saleId);
  const p = a.params;
  const body = new Writer().u64(a.saleId).u64(p.rateNum).u64(p.rateDen).u64(p.softCap).u64(p.hardCap).u64(p.minContribution).u64(p.maxPerWallet)
    .i64(p.startTs).i64(p.endTs).u16(p.tgeBps).i64(p.cliffSeconds).i64(p.vestingSeconds).optKey(a.guardian).bytes();
  const ix = new TransactionInstruction({
    programId: programId(),
    keys: [
      m(a.creator, true, true), m(sale, true), m(a.tokenMint), m(NATIVE_MINT), m(tokenVaultPda(sale), true), m(quoteVaultPda(sale), true),
      m(getAssociatedTokenAddressSync(a.tokenMint, a.creator), true), m(a.treasury), m(TOKEN_PROGRAM_ID), m(SystemProgram.programId),
    ],
    data: data(IX.initialize_sale, body),
  });
  return { sale, ixs: [ix] };
}

/** Wraps `lamports` SOL, contributes it, and unwraps anything left (normally nothing). */
export function buildContribute(a: { contributor: PublicKey; sale: PublicKey; lamports: bigint }) {
  const wsol = getAssociatedTokenAddressSync(NATIVE_MINT, a.contributor);
  return [
    createAssociatedTokenAccountIdempotentInstruction(a.contributor, wsol, a.contributor, NATIVE_MINT),
    SystemProgram.transfer({ fromPubkey: a.contributor, toPubkey: wsol, lamports: a.lamports }),
    createSyncNativeInstruction(wsol),
    new TransactionInstruction({
      programId: programId(),
      keys: [m(a.contributor, true, true), m(a.sale, true), m(contributionPda(a.sale, a.contributor), true), m(NATIVE_MINT), m(wsol, true), m(quoteVaultPda(a.sale), true), m(TOKEN_PROGRAM_ID), m(SystemProgram.programId)],
      data: data(IX.contribute, new Writer().u64(a.lamports).bytes()),
    }),
    createCloseAccountInstruction(wsol, a.contributor, a.contributor),
  ];
}

/** Anyone can finalize a successful sale. If the caller is the treasury, the raised wSOL is unwrapped to SOL in the same transaction. */
export function buildFinalize(a: { payer: PublicKey; sale: SaleState }) {
  const s = a.sale;
  const treasuryAta = getAssociatedTokenAddressSync(s.quoteMint, s.treasury, true);
  const ixs = [new TransactionInstruction({
    programId: programId(),
    keys: [
      m(a.payer, true, true), m(s.address, true), m(s.tokenMint), m(s.quoteMint), m(tokenVaultPda(s.address), true), m(quoteVaultPda(s.address), true),
      m(s.treasury), m(treasuryAta, true), m(s.creator), m(getAssociatedTokenAddressSync(s.tokenMint, s.creator, true), true),
      m(TOKEN_PROGRAM_ID), m(ASSOCIATED_TOKEN_PROGRAM_ID), m(SystemProgram.programId),
    ],
    data: data(IX.finalize),
  })];
  if (a.payer.equals(s.treasury) && s.quoteMint.equals(NATIVE_MINT)) ixs.push(createCloseAccountInstruction(treasuryAta, s.treasury, s.treasury));
  return ixs;
}

export function buildClaim(a: { contributor: PublicKey; sale: SaleState }) {
  const s = a.sale;
  return [new TransactionInstruction({
    programId: programId(),
    keys: [
      m(a.contributor, true, true), m(s.address, true), m(contributionPda(s.address, a.contributor), true), m(s.tokenMint), m(tokenVaultPda(s.address), true),
      m(getAssociatedTokenAddressSync(s.tokenMint, a.contributor), true), m(TOKEN_PROGRAM_ID), m(ASSOCIATED_TOKEN_PROGRAM_ID), m(SystemProgram.programId),
    ],
    data: data(IX.claim),
  })];
}

/** Refund into a fresh wSOL account, then unwrap so the contributor gets SOL back. */
export function buildRefund(a: { contributor: PublicKey; sale: SaleState }) {
  const s = a.sale;
  const wsol = getAssociatedTokenAddressSync(NATIVE_MINT, a.contributor);
  return [
    createAssociatedTokenAccountIdempotentInstruction(a.contributor, wsol, a.contributor, NATIVE_MINT),
    new TransactionInstruction({
      programId: programId(),
      keys: [m(a.contributor, false, true), m(s.address, true), m(contributionPda(s.address, a.contributor), true), m(s.quoteMint), m(quoteVaultPda(s.address), true), m(wsol, true), m(TOKEN_PROGRAM_ID)],
      data: data(IX.refund),
    }),
    createCloseAccountInstruction(wsol, a.contributor, a.contributor),
  ];
}

export function buildCancel(a: { creator: PublicKey; sale: PublicKey }) {
  return [new TransactionInstruction({ programId: programId(), keys: [m(a.creator, false, true), m(a.sale, true)], data: data(IX.cancel) })];
}

export function buildReclaimDeposit(a: { creator: PublicKey; sale: SaleState }) {
  const s = a.sale;
  const ata = getAssociatedTokenAddressSync(s.tokenMint, a.creator);
  return [
    createAssociatedTokenAccountIdempotentInstruction(a.creator, ata, a.creator, s.tokenMint),
    new TransactionInstruction({
      programId: programId(),
      keys: [m(a.creator, false, true), m(s.address, true), m(s.tokenMint), m(tokenVaultPda(s.address), true), m(ata, true), m(TOKEN_PROGRAM_ID)],
      data: data(IX.reclaim_deposit),
    }),
  ];
}

/** Guardian only: pause or resume new contributions. Cannot move funds or block refunds, claims or finalisation. */
export function buildSetPaused(a: { guardian: PublicKey; sale: PublicKey; paused: boolean }) {
  return [new TransactionInstruction({ programId: programId(), keys: [m(a.guardian, false, true), m(a.sale, true)], data: data(IX.set_paused, new Writer().bool(a.paused).bytes()) })];
}

/** Guardian only: give up the guardian role for good (refused while the sale is paused). Nobody can pause afterwards. */
export function buildRenounceGuardian(a: { guardian: PublicKey; sale: PublicKey }) {
  return [new TransactionInstruction({ programId: programId(), keys: [m(a.guardian, false, true), m(a.sale, true)], data: data(IX.renounce_guardian) })];
}

/** Anyone: sends surplus sale tokens to the creator and surplus quote to the sale's fixed treasury. Never touches what is owed. */
export function buildSweep(a: { payer: PublicKey; sale: SaleState }) {
  const s = a.sale;
  return [new TransactionInstruction({
    programId: programId(),
    keys: [
      m(a.payer, true, true), m(s.address), m(s.tokenMint), m(s.quoteMint), m(tokenVaultPda(s.address), true), m(quoteVaultPda(s.address), true),
      m(s.treasury), m(getAssociatedTokenAddressSync(s.quoteMint, s.treasury, true), true), m(s.creator), m(getAssociatedTokenAddressSync(s.tokenMint, s.creator, true), true),
      m(TOKEN_PROGRAM_ID), m(ASSOCIATED_TOKEN_PROGRAM_ID), m(SystemProgram.programId),
    ],
    data: data(IX.sweep),
  })];
}

/** Closes a settled contribution record (refunded, or fully claimed) and returns its rent to the contributor. */
export function buildCloseContribution(a: { contributor: PublicKey; sale: PublicKey }) {
  return [new TransactionInstruction({
    programId: programId(),
    keys: [m(a.contributor, true, true), m(a.sale), m(contributionPda(a.sale, a.contributor), true)],
    data: data(IX.close_contribution),
  })];
}

/** JSON-safe view of a sale (bigints as strings) for API responses. */
export function serializeSale(s: SaleState) {
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v instanceof PublicKey ? v.toBase58() : typeof v === "bigint" ? v.toString() : v])) as Record<keyof SaleState, string | number | boolean | null>;
}
