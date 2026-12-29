"use client";
import { Transaction, type Connection, type Keypair, type PublicKey, type TransactionInstruction } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import { haptic } from "@/components/providers/preferences-provider";
import { simulateUnsigned } from "@/lib/solana/simulate";
import { TX_UNCONFIRMED } from "./tx-errors";

/**
 * Builds a transaction, asks the connected wallet to sign and send it (the user approves in their
 * wallet — nothing is ever signed automatically), then polls for confirmation over HTTP.
 * Simulation runs first so the user is not asked to sign a transaction that would fail.
 */
/**
 * True when the simulation failed because the wallet cannot pay: too little SOL, or none at all on this
 * network. A wallet with no SOL has no account yet, and the runtime reports that as InvalidAccountForFee
 * or AccountNotFound rather than as a balance error.
 */
export function isFundsError(err: unknown, log: string) {
  const e = JSON.stringify(err ?? "");
  return /insufficient (funds|lamports)/i.test(log) || /InsufficientFunds|InvalidAccountForFee|AccountNotFound/.test(e);
}

export async function sendWithWallet(connection: Connection, wallet: Pick<WalletContextState, "publicKey" | "sendTransaction">, ixs: TransactionInstruction[], signers: Keypair[] = []) {
  if (!wallet.publicKey) throw new Error("WALLET_NOT_CONNECTED");
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: wallet.publicKey as PublicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  if (signers.length) tx.partialSign(...signers);
  const sim = await simulateUnsigned(connection, tx);
  if (sim.value.err) {
    const log = sim.value.logs?.slice(-4).join(" · ") ?? "";
    const insufficient = isFundsError(sim.value.err, log) || /0x1\b/.test(log);
    throw new Error(insufficient ? "INSUFFICIENT_FUNDS" : `SIMULATION_FAILED: ${JSON.stringify(sim.value.err)} ${log}`);
  }
  const signature = await wallet.sendTransaction(tx, connection, { signers, preflightCommitment: "confirmed" });
  return { signature, lastValidBlockHeight };
}

export async function waitForConfirmation(connection: Connection, signature: string, lastValidBlockHeight: number, timeoutMs = 90_000) {
  const start = Date.now();
  let failure: string | null = null;
  const look = async () => {
    const s = (await connection.getSignatureStatuses([signature])).value[0];
    if (s?.err) failure = "TX_FAILED";
    return !s || s.err ? null : s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized" ? "done" : "seen";
  };
  while (Date.now() - start < timeoutMs) {
    try {
      let s = await look();
      if (!s && !failure && (await connection.getBlockHeight("confirmed")) > lastValidBlockHeight) {
        s = await look(); // it can have landed between the two answers
        if (!s && !failure) failure = "TX_EXPIRED";
      }
      if (s === "done") { haptic([12, 40, 12]); return true; }
    } catch {
      // A lost answer says nothing about the transaction, which is already sent: calling it failed invites a second one (BUG-068).
    }
    if (failure) throw new Error(failure);
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

/**
 * Like waitForConfirmation, but a timeout is an error (TX_UNCONFIRMED) instead of `false`. Use it wherever the next
 * step would report success: a transaction that is not confirmed must never be shown as done.
 */
export async function confirmOrThrow(connection: Connection, signature: string, lastValidBlockHeight: number, timeoutMs = 90_000) {
  if (!(await waitForConfirmation(connection, signature, lastValidBlockHeight, timeoutMs))) throw new Error(TX_UNCONFIRMED);
}

/** Sign (in the wallet) and send a server-built unsigned legacy transaction; extra local signers sign first. */
export async function sendSerializedWithWallet(connection: Connection, wallet: Pick<WalletContextState, "publicKey" | "sendTransaction">, b64: string, signers: Keypair[] = []) {
  if (!wallet.publicKey) throw new Error("WALLET_NOT_CONNECTED");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const tx = Transaction.from(bytes);
  if (!tx.feePayer?.equals(wallet.publicKey)) throw new Error("FEE_PAYER_MISMATCH");
  const sim = await simulateUnsigned(connection, tx);
  if (sim.value.err) {
    const log = sim.value.logs?.slice(-3).join(" · ") ?? "";
    throw new Error(isFundsError(sim.value.err, log) ? "INSUFFICIENT_FUNDS" : `SIMULATION_FAILED: ${JSON.stringify(sim.value.err)} ${log}`);
  }
  return wallet.sendTransaction(tx, connection, { signers, preflightCommitment: "confirmed" });
}
