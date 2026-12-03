"use client";
import { Transaction, type Connection, type Keypair, type PublicKey, type TransactionInstruction } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";

/**
 * Builds a transaction, asks the connected wallet to sign and send it (the user approves in their
 * wallet — nothing is ever signed automatically), then polls for confirmation over HTTP.
 * Simulation runs first so the user is not asked to sign a transaction that would fail.
 */
export async function sendWithWallet(connection: Connection, wallet: Pick<WalletContextState, "publicKey" | "sendTransaction">, ixs: TransactionInstruction[], signers: Keypair[] = []) {
  if (!wallet.publicKey) throw new Error("WALLET_NOT_CONNECTED");
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: wallet.publicKey as PublicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  if (signers.length) tx.partialSign(...signers);
  const sim = await connection.simulateTransaction(tx);
  if (sim.value.err) {
    const log = sim.value.logs?.slice(-4).join(" · ") ?? "";
    const insufficient = /insufficient (funds|lamports)/i.test(log) || JSON.stringify(sim.value.err).includes("InsufficientFunds") || /0x1\b/.test(log);
    throw new Error(insufficient ? "INSUFFICIENT_FUNDS" : `SIMULATION_FAILED: ${JSON.stringify(sim.value.err)} ${log}`);
  }
  const signature = await wallet.sendTransaction(tx, connection, { signers, preflightCommitment: "confirmed" });
  return { signature, lastValidBlockHeight };
}

export async function waitForConfirmation(connection: Connection, signature: string, lastValidBlockHeight: number, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { value } = await connection.getSignatureStatuses([signature]);
    const s = value[0];
    if (s?.err) throw new Error("TX_FAILED");
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return true;
    if ((await connection.getBlockHeight("confirmed")) > lastValidBlockHeight) throw new Error("TX_EXPIRED");
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}
