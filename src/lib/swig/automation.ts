/**
 * Automated copy-trading buys on a Swig smart wallet (option 5a in docs/TRADING_VAULT_DESIGN.md).
 *
 * The user's own wallet is the Swig wallet's root authority (it can do anything, including withdraw and remove roles).
 * OZRAN's executor key gets one extra role that can only:
 *  - call Jupiter, the token programs, the associated-token program and the system program;
 *  - spend at most `dailyCapLamports` of SOL per window (the Swig program measures every lamport that leaves the wallet);
 *  - spend at most the same amount of wrapped SOL (WSOL) per window: a Jupiter buy wraps SOL and the swap then spends
 *    the WSOL, which the program counts as a token debit (tested: without this limit the swap step is refused).
 * The role has no token limit for any other mint, so the program refuses any instruction that would lower another
 * token balance, and it refuses SetAuthority, Approve and CloseAccount on the wallet's token accounts (tested):
 * the executor can never sell or move the tokens it bought. Sells stay with the user (one click, signed by them).
 *
 * Nothing here holds or sees the user's key: these builders return instructions the user signs in their own wallet.
 */
import { PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import {
  Actions, createEd25519AuthorityInfo, findSwigPda, getAddAuthorityInstructions, getCreateSwigInstruction,
  getRemoveAuthorityInstructions, getSignInstructions, getSwigWalletAddress, type Swig,
} from "@swig-wallet/classic";
import { PROGRAMS } from "@/lib/solana/inspect-tx";

export const SWIG_PROGRAM_ID = "swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB";

/** About one day of slots at ~400 ms per slot. Swig windows are counted in slots, not seconds. */
export const SLOTS_PER_DAY = 216_000n;
/** Hard ceilings the app enforces on top of what the user chooses (design §7). */
export const MAX_DAILY_CAP_LAMPORTS = 5_000_000_000n; // 5 SOL
export const DEFAULT_DAILY_CAP_LAMPORTS = 500_000_000n; // 0.5 SOL
export const DEFAULT_MAX_TRADE_LAMPORTS = 100_000_000n; // 0.1 SOL (enforced by the executor; Swig caps the window)

export type AutomationPolicy = { dailyCapLamports: bigint; windowSlots?: bigint };

/** Validates a policy the user chose. Returns an error key, or null. */
export function validatePolicy(p: AutomationPolicy): string | null {
  if (p.dailyCapLamports <= 0n) return "capZero";
  if (p.dailyCapLamports > MAX_DAILY_CAP_LAMPORTS) return "capTooHigh";
  if (p.windowSlots != null && (p.windowSlots < 1_000n || p.windowSlots > 30n * SLOTS_PER_DAY)) return "window";
  return null;
}

/** Programs the executor role may call at the top level of what it signs through Swig. */
export const EXECUTOR_PROGRAMS = [PROGRAMS.jupiterSwap, PROGRAMS.ata] as const;

/** Wrapped SOL: the only mint the executor may spend (it is the SOL side of a buy). */
export const WSOL_MINT = "So11111111111111111111111111111111111111112";

/** The executor role: a few programs, a recurring SOL limit and the same recurring WSOL limit. No other token can be spent. */
export function executorActions(p: AutomationPolicy) {
  const bad = validatePolicy(p);
  if (bad) throw new Error(`Invalid automation policy: ${bad}`);
  const window = p.windowSlots ?? SLOTS_PER_DAY;
  let b = Actions.set().programCurated(); // System, SPL Token, Token-2022, Stake: needed to wrap SOL for a buy
  for (const id of EXECUTOR_PROGRAMS) b = b.programLimit({ programId: new PublicKey(id) });
  return b
    .solRecurringLimit({ recurringAmount: p.dailyCapLamports, window })
    .tokenRecurringLimit({ mint: new PublicKey(WSOL_MINT), recurringAmount: p.dailyCapLamports, window })
    .get();
}

/** A new Swig wallet whose only authority is the user's own wallet, with full control. */
export async function buildCreateWallet(owner: PublicKey, id: Uint8Array) {
  const swigAddress = findSwigPda(id);
  const ix = await getCreateSwigInstruction({ payer: owner, id, actions: Actions.set().all().get(), authorityInfo: createEd25519AuthorityInfo(owner) });
  return { swigAddress, ixs: [ix] };
}

/** Where the Swig wallet holds its SOL and tokens (a system-owned PDA). */
export const walletAddress = (swig: Swig) => getSwigWalletAddress(swig);

/** Owner moves SOL into the Swig wallet. A plain transfer from the user's own wallet. */
export async function buildDeposit(swig: Swig, owner: PublicKey, lamports: bigint) {
  return [SystemProgram.transfer({ fromPubkey: owner, toPubkey: await walletAddress(swig), lamports })];
}

const ownerRole = (swig: Swig, owner: PublicKey) => {
  const r = swig.findRolesByEd25519SignerPk(owner)[0];
  if (!r) throw new Error("This wallet is not an authority of the Swig wallet");
  return r.id;
};
export const executorRole = (swig: Swig, executor: PublicKey) => swig.findRolesByEd25519SignerPk(executor)[0]?.id ?? null;

/** Owner grants the executor key its limited role. */
export async function buildGrantExecutor(swig: Swig, owner: PublicKey, executor: PublicKey, p: AutomationPolicy) {
  if (executorRole(swig, executor) != null) throw new Error("The executor already has a role on this wallet");
  return getAddAuthorityInstructions(swig, ownerRole(swig, owner), createEd25519AuthorityInfo(executor), executorActions(p), { payer: owner });
}

/** Owner removes the executor role. Effective in the next block; nothing else changes. */
export async function buildRevokeExecutor(swig: Swig, owner: PublicKey, executor: PublicKey) {
  const role = executorRole(swig, executor);
  if (role == null) throw new Error("The executor has no role on this wallet");
  return getRemoveAuthorityInstructions(swig, ownerRole(swig, owner), role, { payer: owner });
}

/** Owner withdraws SOL from the Swig wallet to their own wallet. Never blocked by the executor's role. */
export async function buildWithdrawSol(swig: Swig, owner: PublicKey, lamports: bigint) {
  const from = await walletAddress(swig);
  return getSignInstructions(swig, ownerRole(swig, owner), [SystemProgram.transfer({ fromPubkey: from, toPubkey: owner, lamports })], false, { payer: owner });
}

/** Executor wraps instructions (built with the Swig wallet address as the user) so Swig signs them within the role's limits. */
export async function buildExecutorSign(swig: Swig, executor: PublicKey, inner: TransactionInstruction[]) {
  const role = executorRole(swig, executor);
  if (role == null) throw new Error("Automation is not enabled for this wallet");
  return getSignInstructions(swig, role, inner, false, { payer: executor });
}
