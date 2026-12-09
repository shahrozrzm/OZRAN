/**
 * Automated copy-trading buys on a Swig smart wallet (option 5a in docs/TRADING_VAULT_DESIGN.md).
 *
 * The user's own wallet is the Swig wallet's root authority (it can do anything, including withdraw and remove roles).
 * OZRAN's executor key gets one extra role that can only:
 *  - call the network's swap program (Jupiter on mainnet, Raydium CPMM on devnet), the token programs, the
 *    associated-token program and the system program;
 *  - spend at most `dailyCapLamports` of SOL per window (the Swig program measures every lamport that leaves the wallet);
 *  - spend at most the same amount of wrapped SOL (WSOL) per window: a Jupiter buy wraps SOL and the swap then spends
 *    the WSOL, which the program counts as a token debit (tested: without this limit the swap step is refused).
 * The role has no token limit for any other mint, so the program refuses any instruction that would lower another
 * token balance, and it refuses SetAuthority, Approve and CloseAccount on the wallet's token accounts (tested):
 * the executor can never sell or move the tokens it bought. Sells stay with the user (one click, signed by them).
 * Closing a token account is refused too, even back to the wallet itself, so buys leave the WSOL account open.
 *
 * Nothing here holds or sees the user's key: these builders return instructions the user signs in their own wallet.
 */
import { PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import {
  Actions, createEd25519AuthorityInfo, findSwigPda, getAddAuthorityInstructions, getCreateSwigInstruction,
  getRemoveAuthorityInstructions, getSignInstructions, getSwigWalletAddress, type Swig,
} from "@swig-wallet/classic";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PROGRAMS } from "@/lib/solana/inspect-tx";
import { CPMM } from "@/lib/solana/cpmm";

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

export type AutomationNetwork = "devnet" | "mainnet";
/**
 * Programs the executor role may call at the top level of what it signs through Swig, per network:
 * mainnet routes through Jupiter; devnet (where Jupiter has no liquidity) goes straight to Raydium CPMM pools.
 */
export const executorPrograms = (network: AutomationNetwork): string[] =>
  [network === "mainnet" ? PROGRAMS.jupiterSwap : CPMM.devnet.programId.toBase58(), PROGRAMS.ata];

/** Wrapped SOL: the only mint the executor may spend (it is the SOL side of a buy). */
export const WSOL_MINT = "So11111111111111111111111111111111111111112";

/** The executor role: a few programs, a recurring SOL limit and the same recurring WSOL limit. No other token can be spent. */
export function executorActions(p: AutomationPolicy, network: AutomationNetwork) {
  const bad = validatePolicy(p);
  if (bad) throw new Error(`Invalid automation policy: ${bad}`);
  const window = p.windowSlots ?? SLOTS_PER_DAY;
  let b = Actions.set().programCurated(); // System, SPL Token, Token-2022, Stake: needed to wrap SOL for a buy
  for (const id of executorPrograms(network)) b = b.programLimit({ programId: new PublicKey(id) });
  return b
    .solRecurringLimit({ recurringAmount: p.dailyCapLamports, window })
    .tokenRecurringLimit({ mint: new PublicKey(WSOL_MINT), recurringAmount: p.dailyCapLamports, window })
    .get();
}

/** Deterministic Swig id for a user's automation wallet: the same owner always finds the same wallet (no server lookup). */
export async function automationSwigId(owner: PublicKey): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`ozran.copy-automation.v1:${owner.toBase58()}`));
  return new Uint8Array(digest);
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
export async function buildGrantExecutor(swig: Swig, owner: PublicKey, executor: PublicKey, p: AutomationPolicy, network: AutomationNetwork) {
  if (executorRole(swig, executor) != null) throw new Error("The executor already has a role on this wallet");
  return getAddAuthorityInstructions(swig, ownerRole(swig, owner), createEd25519AuthorityInfo(executor), executorActions(p, network), { payer: owner });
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

/**
 * Owner moves a token the automation bought from the Swig wallet to their own wallet (to sell it there, or keep it).
 * Creates the owner's token account if needed (paid by the owner, outside Swig), then a Swig-signed transfer.
 */
export async function buildWithdrawToken(swig: Swig, owner: PublicKey, mint: PublicKey, amount: bigint, tokenProgram: PublicKey = TOKEN_PROGRAM_ID) {
  const wallet = await walletAddress(swig);
  const from = getAssociatedTokenAddressSync(mint, wallet, true, tokenProgram);
  const to = getAssociatedTokenAddressSync(mint, owner, false, tokenProgram);
  return [
    createAssociatedTokenAccountIdempotentInstruction(owner, to, owner, mint, tokenProgram),
    ...(await getSignInstructions(swig, ownerRole(swig, owner), [createTransferInstruction(from, to, wallet, amount, [], tokenProgram)], false, { payer: owner })),
  ];
}

/** Executor wraps instructions (built with the Swig wallet address as the user) so Swig signs them within the role's limits. */
export async function buildExecutorSign(swig: Swig, executor: PublicKey, inner: TransactionInstruction[]) {
  const role = executorRole(swig, executor);
  if (role == null) throw new Error("Automation is not enabled for this wallet");
  return getSignInstructions(swig, role, inner, false, { payer: executor });
}


type Control = { isAllowed: boolean; recurringLimit?: bigint; window: bigint | null };
type RawAction = { permission: number; payload: { data: Record<string, unknown> }; solControl(): Control; tokenControl(mint: PublicKey): Control };
/** Swig permission numbers (@swig-wallet/coder Permission enum). */
const PERM = { SolRecurringLimit: 2, Program: 3, TokenRecurringLimit: 6, ProgramCurated: 14 } as const;

export type RoleCheck =
  | { ok: true; dailyCapLamports: bigint; windowSlots: bigint }
  | { ok: false; reason: "ownerNotRoot" | "noExecutorRole" | "executorTooPowerful" | "noSolCap" | "capTooHigh" | "wsolMismatch" | "programsOpen" };

/**
 * Reads the Swig wallet's roles back from chain data and checks they are exactly the model the app relies on:
 * the user's wallet is root, and the executor role cannot manage authorities, is capped in SOL and WSOL by the same
 * recurring amount within the app's ceiling, cannot spend other tokens and cannot call programs outside its list.
 * The server enables automation only on a wallet that passes.
 */
export function checkAutomationRoles(swig: Swig, owner: PublicKey, executor: PublicKey, network: AutomationNetwork): RoleCheck {
  const ownerR = swig.findRolesByEd25519SignerPk(owner)[0];
  if (!ownerR?.actions.isRoot()) return { ok: false, reason: "ownerNotRoot" };
  const roles = swig.findRolesByEd25519SignerPk(executor);
  if (roles.length !== 1) return { ok: false, reason: "noExecutorRole" };
  const a = roles[0].actions;
  if (a.isRoot() || a.canManageAuthority() || a.canCloseSwigAuthority() || a.canManageAuthorizationLocks()) return { ok: false, reason: "executorTooPowerful" };
  // Exact allowlist of the role's actions: only what executorActions() grants. (The SDK's helpers are not enough here:
  // canUseProgram() is true for any program under ProgramCurated, and solSpend() can return a program action's control.)
  const each = (a as unknown as { actions: RawAction[] }).actions;
  const allowedPrograms = new Set<string>(executorPrograms(network));
  let sol: Control | null = null, wsol: Control | null = null;
  for (const x of each) {
    if (x.permission === PERM.ProgramCurated) continue;
    if (x.permission === PERM.Program && allowedPrograms.has(new PublicKey(x.payload.data.programId as Uint8Array).toBase58())) continue;
    if (x.permission === PERM.SolRecurringLimit && !sol) { sol = x.solControl(); continue; }
    if (x.permission === PERM.TokenRecurringLimit && !wsol && new PublicKey(x.payload.data.mint as Uint8Array).toBase58() === WSOL_MINT) { wsol = x.tokenControl(new PublicKey(WSOL_MINT)); continue; }
    return { ok: false, reason: "programsOpen" };
  }
  if (!sol || sol.recurringLimit == null || sol.window == null) return { ok: false, reason: "noSolCap" };
  const cap = sol.recurringLimit, window = sol.window;
  if (validatePolicy({ dailyCapLamports: cap, windowSlots: window })) return { ok: false, reason: "capTooHigh" };
  if (!wsol || wsol.recurringLimit !== cap || wsol.window !== window) return { ok: false, reason: "wsolMismatch" };
  return { ok: true, dailyCapLamports: cap, windowSlots: window };
}
