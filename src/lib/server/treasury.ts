import "server-only";
import { rpc } from "./rpc";
import { getFee } from "./fees";
import { OFFICIAL_WALLETS, solChange, WALLET_PURPOSES, type Movement, type OfficialWallet, type ParsedTx } from "@/lib/treasury";

const MOVEMENTS = 8;

async function movements(address: string): Promise<Movement[]> {
  const sigs = await rpc<{ signature: string; err: unknown }[]>("mainnet", "getSignaturesForAddress", [address, { limit: MOVEMENTS, commitment: "finalized" }]);
  const out: Movement[] = [];
  // One after another: public RPC endpoints refuse bursts, and the result is shared for ten minutes.
  for (const s of sigs) {
    if (s.err) continue;
    const tx = await rpc<ParsedTx>("mainnet", "getTransaction", [s.signature, { encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 0 }]);
    const change = solChange(tx, address);
    if (change !== null) out.push({ signature: s.signature, at: tx?.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null, lamports: String(change) });
  }
  return out;
}

/** Each official wallet with its balance and latest SOL movements, read from Mainnet. A wallet that fails to read says so. */
export async function officialWallets(): Promise<OfficialWallet[]> {
  const fee = await getFee("token_creation", "mainnet");
  return Promise.all(WALLET_PURPOSES.map(async (purpose): Promise<OfficialWallet> => {
    const address = purpose === "fees" ? (fee.configured ? fee.treasury : null) : OFFICIAL_WALLETS[purpose];
    if (!address) return { purpose, network: "mainnet", address: null, lamports: null, movements: null };
    const [balance, moves] = await Promise.allSettled([rpc<{ value: number }>("mainnet", "getBalance", [address, { commitment: "finalized" }]), movements(address)]);
    return { purpose, network: "mainnet", address, lamports: balance.status === "fulfilled" ? String(balance.value.value) : null, movements: moves.status === "fulfilled" ? moves.value : null };
  }));
}
