/**
 * Runs the independent checks in `src/lib/solana/inspect-tx.ts` on a server-built transaction, in the browser,
 * before the wallet is asked to sign. Two layers:
 *  1. structure: fee payer, allowed programs, no approvals / authority changes / foreign SOL transfers, sane priority fee;
 *  2. outcome: a simulation of the exact bytes, compared with what the user agreed to (at most X spent, at least Y received).
 * Either failing throws `TX_REJECTED: <reason>` and nothing is signed.
 */
import { assertBakedTreasury } from "@/lib/fee-treasuries";
import { readU64LE } from "@/lib/solana/u64";
import { NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey, Transaction, TransactionMessage, VersionedTransaction, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { BASE_PROGRAMS, PROGRAMS, checkDeltas, checkOrderTerms, checkQuoteThreshold, inspectInstructions, sameInstructions, solOverhead, type Expectation, type OrderTerms, type TxPolicy } from "@/lib/solana/inspect-tx";
import { swapFeeLamports } from "@/lib/trade/swap-fee";
import { isFundsError } from "./send-tx";

export class TxRejected extends Error {
  constructor(reason: string) { super(`TX_REJECTED: ${reason}`); }
}

/** Decodes a versioned transaction into its instructions, resolving address lookup tables over RPC. */
export async function decodeVersioned(connection: Connection, vtx: VersionedTransaction) {
  const alts = await Promise.all(vtx.message.addressTableLookups.map(async (l) => {
    const r = await connection.getAddressLookupTable(l.accountKey);
    if (!r.value) throw new TxRejected("An address lookup table could not be read");
    return r.value;
  }));
  return TransactionMessage.decompile(vtx.message, { addressLookupTableAccounts: alts });
}

const TOKEN_AMOUNT_OFFSET = 64;
const tokenAmount = (data: Buffer | Uint8Array | null | undefined) => {
  if (!data || data.length < TOKEN_AMOUNT_OFFSET + 8) return 0n;
  return readU64LE(data, TOKEN_AMOUNT_OFFSET);
};

/** Structure check, then simulation of the exact transaction and comparison of the user's balance changes. */
export async function verifyVersionedTx(connection: Connection, vtx: VersionedTransaction, policy: TxPolicy, expect: readonly Expectation[]) {
  const msg = await decodeVersioned(connection, vtx);
  const i = inspectInstructions(msg.payerKey, msg.instructions, policy);
  if (!i.ok) throw new TxRejected(i.reason);

  const wallet = new PublicKey(policy.wallet);
  const sol = NATIVE_MINT.toBase58();
  const watch: { mint: string; address: PublicKey; native: boolean }[] = [
    { mint: sol, address: wallet, native: true },
    { mint: sol, address: getAssociatedTokenAddressSync(NATIVE_MINT, wallet), native: true },
  ];
  for (const m of new Set(expect.map((e) => e.mint).filter((m) => m !== sol))) {
    for (const program of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
      watch.push({ mint: m, address: getAssociatedTokenAddressSync(new PublicKey(m), wallet, true, program), native: false });
    }
  }
  // Also watch every other writable token account the wallet owns in this transaction, whatever its mint: a route that
  // touches a token the user did not choose must not be able to lower it unnoticed.
  const seen = new Set(watch.map((w) => w.address.toBase58()));
  const writable = [...new Set(msg.instructions.flatMap((ix) => ix.keys.filter((k) => k.isWritable).map((k) => k.pubkey.toBase58())))].filter((k) => !seen.has(k));
  const writableInfo = writable.length ? await connection.getMultipleAccountsInfo(writable.map((k) => new PublicKey(k)), "confirmed") : [];
  writableInfo.forEach((info, k) => {
    if (!info || !(info.owner.equals(TOKEN_PROGRAM_ID) || info.owner.equals(TOKEN_2022_PROGRAM_ID)) || info.data.length < 72) return;
    if (!new PublicKey(info.data.subarray(32, 64)).equals(wallet)) return;
    const mint = new PublicKey(info.data.subarray(0, 32)).toBase58();
    if (mint === sol) return; // wrapped SOL is counted through lamports above
    watch.push({ mint, address: new PublicKey(writable[k]), native: false });
  });
  const pre = await connection.getMultipleAccountsInfo(watch.map((w) => w.address), "confirmed");
  const sim = await connection.simulateTransaction(vtx, { sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed", accounts: { encoding: "base64", addresses: watch.map((w) => w.address.toBase58()) } });
  if (sim.value.err) {
    const log = sim.value.logs?.slice(-3).join(" · ") ?? "";
    throw new Error(isFundsError(sim.value.err, log) ? "INSUFFICIENT_FUNDS" : `SIMULATION_FAILED: ${JSON.stringify(sim.value.err)} ${log}`);
  }
  const post = sim.value.accounts ?? [];
  const deltas = new Map<string, bigint>();
  watch.forEach((w, k) => {
    const before = pre[k], after = post[k];
    const d = w.native
      ? BigInt(after?.lamports ?? 0) - BigInt(before?.lamports ?? 0)
      : tokenAmount(after ? Buffer.from(after.data[0], "base64") : null) - tokenAmount(before?.data);
    deltas.set(w.mint, (deltas.get(w.mint) ?? 0n) + d);
  });
  const bad = checkDeltas(deltas, expect, solOverhead(i, vtx.message.header.numRequiredSignatures));
  if (bad && !bad.ok) throw new TxRejected(bad.reason);
  return msg;
}

/** Legacy transaction built by the server from instructions the browser can rebuild itself: they must match exactly. */
export function verifyRebuilt(b64: string, wallet: PublicKey, expected: readonly TransactionInstruction[] | readonly (readonly TransactionInstruction[])[]) {
  const tx = Transaction.from(Buffer.from(b64, "base64"));
  if (!tx.feePayer?.equals(wallet)) throw new TxRejected("The fee payer is not your wallet");
  const options = (Array.isArray(expected[0]) ? expected : [expected]) as readonly (readonly TransactionInstruction[])[];
  if (!options.some((o) => sameInstructions(tx.instructions, o))) throw new TxRejected("The transaction does not match what you asked for");
}

type SwapQuote = { inputMint?: string; outputMint?: string; inAmount: string; outAmount: string; otherAmountThreshold: string; slippageBps: number; swapMode?: string };

/**
 * Checks a server-built Jupiter swap against what the user saw and chose:
 *  - the quote spends exactly the amount entered, at no more than the user's slippage;
 *  - its minimum output has not fallen more than 2 % below the minimum shown in the confirmation;
 *  - the OZRAN fee is exactly the disclosed percentage of the SOL side (or absent), sent once;
 *  - simulation: no more than the amount leaves the wallet and at least the minimum arrives in it.
 */
export async function verifySwapTx(connection: Connection, a: {
  b64: string; wallet: string; inputMint: string; outputMint: string; amount: bigint; slippageBps: number;
  quote: SwapQuote; platformFee: { lamports: string; treasury: string } | null;
  /** Fee rate shown to the user (0 when no fee was shown). */
  shownFeeBps: number;
  /** Minimum output shown in the confirmation, if any. */
  shownMinOut?: bigint;
}) {
  const { quote: q } = a;
  if (BigInt(q.inAmount) !== a.amount) throw new TxRejected("The quote spends a different amount");
  const loose = checkQuoteThreshold(q, a.slippageBps);
  if (loose) throw new TxRejected(loose);
  if (a.shownMinOut != null && BigInt(q.otherAmountThreshold) * 100n < a.shownMinOut * 98n) throw new TxRejected("The price moved since you confirmed; review the new quote");
  let fee: { treasury: string; lamports: bigint } | null = null;
  if (a.platformFee) {
    const expected = swapFeeLamports({ inputMint: a.inputMint, outputMint: a.outputMint, inAmount: q.inAmount, outAmount: q.outAmount }, a.shownFeeBps);
    if (BigInt(a.platformFee.lamports) !== expected || expected === 0n) throw new TxRejected("The OZRAN fee differs from the amount shown");
    assertBakedTreasury(a.platformFee.treasury);
    fee = { treasury: a.platformFee.treasury, lamports: expected };
  }
  const vtx = VersionedTransaction.deserialize(Buffer.from(a.b64, "base64"));
  await verifyVersionedTx(connection, vtx, { wallet: a.wallet, programs: [...BASE_PROGRAMS, PROGRAMS.jupiterSwap], fee, once: [PROGRAMS.jupiterSwap] }, [
    { kind: "spend", mint: a.inputMint, max: a.amount },
    { kind: "receive", mint: a.outputMint, min: BigInt(q.otherAmountThreshold) },
  ]);
  return vtx;
}

/**
 * A Jupiter limit (Trigger) or DCA (Recurring) order: only that program, no more than the amount entered leaves the wallet,
 * and the order itself says what was entered: token to receive, price or schedule.
 */
export async function verifyOrderTx(connection: Connection, b64: string, terms: OrderTerms) {
  const vtx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
  const program = terms.kind === "limit" ? PROGRAMS.jupiterTrigger : PROGRAMS.jupiterRecurring;
  // The order and escrow accounts the program opens are paid by the user and returned when the order closes.
  const msg = await verifyVersionedTx(connection, vtx, { wallet: terms.wallet, programs: [...BASE_PROGRAMS, program], protocolRentLamports: 20_000_000n, once: [program] }, [{ kind: "spend", mint: terms.inputMint, max: terms.kind === "limit" ? terms.making : terms.total }]);
  const wrong = checkOrderTerms(msg.instructions, terms);
  if (wrong) throw new TxRejected(wrong);
  return vtx;
}

/** A Jupiter order cancellation: only that program, and nothing but fees may leave the wallet. */
export async function verifyCancelTx(connection: Connection, a: { b64: string; wallet: string; kind: "limit" | "dca" }) {
  const vtx = VersionedTransaction.deserialize(Buffer.from(a.b64, "base64"));
  const program = a.kind === "limit" ? PROGRAMS.jupiterTrigger : PROGRAMS.jupiterRecurring;
  await verifyVersionedTx(connection, vtx, { wallet: a.wallet, programs: [...BASE_PROGRAMS, program], once: [program] }, []);
  return vtx;
}
