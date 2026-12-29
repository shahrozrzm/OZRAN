import "server-only";
import { AddressLookupTableAccount, ComputeBudgetProgram, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { rpc } from "@/lib/server/rpc";
import { cached } from "@/lib/market/cache";
import { RENT_MIN_FALLBACK } from "./swap-fee";

const PACKET_LIMIT = 1232;
const COMPUTE_BUDGET = ComputeBudgetProgram.programId.toBase58();

/**
 * Adds one SystemProgram transfer (payer → treasury) to an UNSIGNED Jupiter swap transaction, before the user signs.
 * Nothing else changes: same route, same accounts, same blockhash. Returns null if the result would not fit in a
 * Solana packet, so the caller can fall back to the swap without a fee instead of failing it.
 */
export async function addFeeTransfer(b64: string, payer: string, treasury: string, lamports: bigint): Promise<string | null> {
  const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
  const lookups = tx.message.addressTableLookups ?? [];
  const tables = await Promise.all(lookups.map(async (l) => {
    const acc = await rpc<{ value: { data: [string, string] } | null }>("mainnet", "getAccountInfo", [l.accountKey.toBase58(), { encoding: "base64", commitment: "confirmed" }]);
    if (!acc.value) throw new Error("LOOKUP_TABLE_MISSING");
    return new AddressLookupTableAccount({ key: l.accountKey, state: AddressLookupTableAccount.deserialize(Buffer.from(acc.value.data[0], "base64")) });
  }));
  const msg = TransactionMessage.decompile(tx.message, { addressLookupTableAccounts: tables });
  if (msg.payerKey.toBase58() !== payer) throw new Error("PAYER_MISMATCH");
  // Room for the extra instruction in the compute budget Jupiter set (a transfer uses ~150 CU).
  for (const ix of msg.instructions) {
    if (ix.programId.toBase58() === COMPUTE_BUDGET && ix.data[0] === 2 && ix.data.length >= 5) {
      const units = ix.data.readUInt32LE(1);
      const data = Buffer.from(ix.data);
      data.writeUInt32LE(Math.min(1_400_000, units + 1_000), 1);
      ix.data = data;
    }
  }
  msg.instructions.push(SystemProgram.transfer({ fromPubkey: new PublicKey(payer), toPubkey: new PublicKey(treasury), lamports }));
  try {
    const bytes = new VersionedTransaction(msg.compileToV0Message(tables)).serialize();
    return bytes.length <= PACKET_LIMIT ? Buffer.from(bytes).toString("base64") : null;
  } catch {
    return null; // too large to encode
  }
}

/**
 * Solana rejects a transfer that would leave an account below the network's minimum balance. An empty treasury therefore
 * cannot receive small fees; skip the fee rather than make the user's swap fail. Funded once, this is always true.
 */
export async function canReceiveLamports(account: string, lamports: bigint) {
  if (lamports >= RENT_MIN_FALLBACK) return true;
  const balance = await cached(`balance:${account}`, 5 * 60_000, async () => BigInt((await rpc<{ value: number }>("mainnet", "getBalance", [account, { commitment: "confirmed" }])).value)).catch(() => 0n);
  if (balance + lamports >= RENT_MIN_FALLBACK) return true;
  const min = await cached("rent-min:mainnet", 6 * 3_600_000, async () => BigInt(await rpc<number>("mainnet", "getMinimumBalanceForRentExemption", [0]))).catch(() => RENT_MIN_FALLBACK);
  return balance + lamports >= min;
}
