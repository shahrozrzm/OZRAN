/**
 * Independent checks on transactions the OZRAN server builds, run in the browser before the wallet is asked to sign.
 *
 * The server is not trusted to be honest here: if it were compromised, it could add an instruction that sends the
 * user's SOL elsewhere, approves a spender, hands over an account, or sets an absurd priority fee. These rules are
 * pure (no network) and unit-tested; `src/lib/client/verify-server-tx.ts` feeds them the decoded transaction and a
 * simulation of it.
 */
import { NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";

export const PROGRAMS = {
  system: SystemProgram.programId.toBase58(),
  computeBudget: ComputeBudgetProgram.programId.toBase58(),
  token: TOKEN_PROGRAM_ID.toBase58(),
  token2022: TOKEN_2022_PROGRAM_ID.toBase58(),
  ata: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  jupiterSwap: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
  jupiterTrigger: "j1o2qRpjcyUwEvwtcfhEQefh773ZgjxcVRry7LDqg5X",
  jupiterRecurring: "DCA265Vj8a9CEuX1eb1LWRnDT7uK6q1xMipnNyatn23M",
} as const;

/** Programs every Jupiter transaction may call at the top level. Routing into AMMs happens inside Jupiter's own program. */
export const BASE_PROGRAMS = [PROGRAMS.system, PROGRAMS.computeBudget, PROGRAMS.token, PROGRAMS.token2022, PROGRAMS.ata];
/**
 * Programs some wallets add while signing (Phantom adds Lighthouse balance assertions, others add a memo). They cannot
 * move funds, so a signed order that carries them is still a plain Jupiter order. Only the server relay accepts them;
 * the browser check runs before the wallet adds anything.
 */
export const WALLET_ADDED_PROGRAMS = [
  "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95", // Lighthouse (assertions only)
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", // SPL Memo v2
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo", // SPL Memo v1
] as const;

/** Highest priority fee accepted without question: 0.01 SOL. OZRAN asks Jupiter for at most 0.001 SOL. */
export const MAX_PRIORITY_LAMPORTS = 10_000_000n;
/** Rent a new token account costs (165 bytes; Token-2022 accounts are a little larger, so round up). */
export const TOKEN_ACCOUNT_RENT = 2_100_000n;
const DEFAULT_CU_PER_IX = 200_000n;
const MAX_CU = 1_400_000n;

export type TxPolicy = {
  /** The connected wallet: must pay the fee, and is the only account SOL may move to (via its own wrapped-SOL account). */
  wallet: string;
  /** Programs allowed at the top level. */
  programs: readonly string[];
  /** The OZRAN fee shown to the user, if any: at most one transfer, of exactly this amount, to this treasury. */
  fee?: { treasury: string; lamports: bigint } | null;
  maxPriorityLamports?: bigint;
  /** Rent the called protocol creates for its own accounts (an order or a DCA account), paid by the user. */
  protocolRentLamports?: bigint;
  /** Programs that may appear at most once at the top level (e.g. exactly one Jupiter route, never a second hidden one). */
  once?: readonly string[];
};

export type Inspection =
  | { ok: true; priorityLamports: bigint; newAccounts: number; feeLamports: bigint; protocolRentLamports: bigint }
  | { ok: false; reason: string };

const fail = (reason: string): Inspection => ({ ok: false, reason });
const u32 = (d: Uint8Array, o = 0) => d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] * 2 ** 24);
function u64(d: Uint8Array, o: number) {
  let v = 0n;
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(d[o + i] ?? 0);
  return v;
}

/** SPL Token instructions allowed at the top level (by discriminator), with why. */
const TOKEN_OK = new Set([
  1, 16, 18, // InitializeAccount / 2 / 3: a new account for the user
  17, // SyncNative: wrap SOL the user just moved into their own wrapped-SOL account
  9, // CloseAccount: allowed only when the rent goes back to the wallet (checked below)
  5, // Revoke: removes a delegate, never adds one
]);

/** Checks every top-level instruction against the policy. Pure; the caller decodes the transaction. */
export function inspectInstructions(payer: PublicKey, ixs: readonly TransactionInstruction[], p: TxPolicy): Inspection {
  if (payer.toBase58() !== p.wallet) return fail("The fee payer is not your wallet");
  const calls = new Map<string, number>();
  const allowed = new Set(p.programs);
  const wallet = new PublicKey(p.wallet);
  const wsol = getAssociatedTokenAddressSync(NATIVE_MINT, wallet).toBase58();
  let cuLimit: bigint | null = null, cuPrice = 0n, newAccounts = 0, feeSeen = 0n, nonBudget = 0;

  for (const ix of ixs) {
    const program = ix.programId.toBase58();
    if (!allowed.has(program)) return fail(`Unexpected program ${program}`);
    const d = ix.data;

    if (program === PROGRAMS.computeBudget) {
      if (d[0] === 2) cuLimit = BigInt(u32(d, 1));
      else if (d[0] === 3) cuPrice = u64(d, 1);
      continue;
    }
    nonBudget++;

    if (program === PROGRAMS.system) {
      const kind = u32(d);
      if (kind === 2) {
        const to = ix.keys[1]?.pubkey.toBase58();
        const lamports = u64(d, 4);
        if (to === wsol || to === p.wallet) continue; // wrapping SOL into the user's own account
        if (p.fee && to === p.fee.treasury) {
          if (feeSeen > 0n) return fail("The OZRAN fee appears twice");
          if (lamports !== p.fee.lamports) return fail("The OZRAN fee differs from the amount shown");
          feeSeen = lamports;
          continue;
        }
        return fail(`Unexpected SOL transfer to ${to}`);
      }
      if (kind === 0 || kind === 3) {
        // CreateAccount / CreateAccountWithSeed: only for a temporary token account (e.g. wrapped SOL).
        const owner = new PublicKey(d.slice(d.length - 32)).toBase58();
        if (owner !== PROGRAMS.token && owner !== PROGRAMS.token2022) return fail("Creates an account owned by an unexpected program");
        newAccounts++;
        continue;
      }
      // Assign, Allocate, nonce and seed-transfer instructions can hand over or drain an account.
      return fail(`System instruction ${kind} is not allowed`);
    }

    if (program === PROGRAMS.token || program === PROGRAMS.token2022) {
      if (!TOKEN_OK.has(d[0])) return fail(`Token instruction ${d[0]} is not allowed (approve, transfer, authority or burn)`);
      if (d[0] === 9 && ix.keys[1]?.pubkey.toBase58() !== p.wallet) return fail("Closes a token account into someone else's wallet");
      continue;
    }

    if (program === PROGRAMS.ata) {
      if (d.length && d[0] === 2) return fail("RecoverNested is not allowed");
      newAccounts++;
      continue;
    }
    // Any other allowed program (Jupiter, Squads) is checked by simulation or by rebuilding the instruction.
    if (p.once?.includes(program)) {
      calls.set(program, (calls.get(program) ?? 0) + 1);
      if (calls.get(program)! > 1) return fail("The transaction contains more than one trade instruction");
    }
  }

  const limit = cuLimit ?? (DEFAULT_CU_PER_IX * BigInt(nonBudget) > MAX_CU ? MAX_CU : DEFAULT_CU_PER_IX * BigInt(nonBudget));
  const priorityLamports = (cuPrice * limit + 999_999n) / 1_000_000n;
  if (priorityLamports > (p.maxPriorityLamports ?? MAX_PRIORITY_LAMPORTS)) return fail("The priority fee is unusually high");
  return { ok: true, priorityLamports, newAccounts, feeLamports: feeSeen, protocolRentLamports: p.protocolRentLamports ?? 0n };
}

/**
 * The most SOL a transaction may cost on top of the trade itself: network fee, priority fee, rent for new
 * accounts and the disclosed OZRAN fee. Used to bound what the simulation shows leaving the wallet.
 */
export function solOverhead(i: Extract<Inspection, { ok: true }>, signatures: number) {
  return BigInt(signatures) * 5_000n + i.priorityLamports + BigInt(i.newAccounts) * TOKEN_ACCOUNT_RENT + i.feeLamports + i.protocolRentLamports;
}

export type Expectation =
  /** Selling: this mint (or SOL) may go down by at most `max`. */
  | { kind: "spend"; mint: string; max: bigint }
  /** Buying: this mint (or SOL) must go up by at least `min`. */
  | { kind: "receive"; mint: string; min: bigint };

/**
 * Compares balance changes from a simulation with what the user agreed to. `deltas` maps a mint (or
 * NATIVE_MINT for SOL, wallet plus wrapped-SOL account) to post − pre for the user.
 */
export function checkDeltas(deltas: ReadonlyMap<string, bigint>, expect: readonly Expectation[], overheadLamports: bigint): Inspection | null {
  const sol = NATIVE_MINT.toBase58();
  for (const e of expect) {
    const delta = deltas.get(e.mint) ?? 0n;
    const slack = e.mint === sol ? overheadLamports : 0n;
    if (e.kind === "spend" && -delta > e.max + slack) return fail("The transaction takes more than the amount shown");
    if (e.kind === "receive" && delta < e.min - slack) return fail("The transaction does not deliver the amount shown to your wallet");
  }
  // No other token of the user's may go down: a hidden second route or transfer would show here.
  for (const [mint, delta] of deltas) {
    if (mint !== sol && delta < 0n && !expect.some((e) => e.mint === mint && e.kind === "spend")) return fail("The transaction takes a token you did not choose");
  }
  // Nothing outside the trade: SOL may only fall by the overhead unless SOL is part of the trade.
  if (!expect.some((e) => e.mint === sol) && -(deltas.get(sol) ?? 0n) > overheadLamports) return fail("The transaction takes more SOL than its fees");
  return null;
}

/** Minimum output the quote promises at the user's slippage. Rejects a quote whose threshold is looser than that. */
export function checkQuoteThreshold(q: { outAmount: string; otherAmountThreshold: string; slippageBps: number; swapMode?: string }, userSlippageBps: number): string | null {
  if (q.swapMode && q.swapMode !== "ExactIn") return "Only exact-input quotes are supported";
  const out = BigInt(q.outAmount), min = BigInt(q.otherAmountThreshold);
  const floor = (out * BigInt(10_000 - userSlippageBps)) / 10_000n;
  if (q.slippageBps > userSlippageBps || min < floor) return "The quote allows more slippage than you set";
  return null;
}

/**
 * Byte-for-byte comparison of instructions: program, data and account order. Signer and writable flags are not
 * compared: a decoded transaction derives them for the whole message, and only the user's wallet (plus a create key
 * generated in this browser) can sign anyway.
 */
export function sameInstructions(a: readonly TransactionInstruction[], b: readonly TransactionInstruction[]) {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i];
    if (!x.programId.equals(y.programId) || x.keys.length !== y.keys.length) return false;
    if (Buffer.compare(Buffer.from(x.data), Buffer.from(y.data)) !== 0) return false;
    return x.keys.every((k, j) => k.pubkey.equals(y.keys[j].pubkey));
  });
}

/**
 * Server-side relay guard: the top-level programs of a signed versioned transaction (program ids are always static
 * keys, so no lookup tables are needed). Used before forwarding a signed order to Jupiter.
 */
export function topLevelPrograms(message: { staticAccountKeys: PublicKey[]; compiledInstructions: { programIdIndex: number }[] }) {
  return [...new Set(message.compiledInstructions.map((ix) => message.staticAccountKeys[ix.programIdIndex]?.toBase58() ?? "?"))];
}
