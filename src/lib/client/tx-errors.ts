/**
 * Wallet/network outcomes shared by every transaction flow, translated under `common`. Pure, so it is unit-tested.
 * TX_UNCONFIRMED means the wallet sent the transaction but it was not seen as confirmed in time: it may still land
 * or expire, so it must never be reported as done.
 */
export const TX_UNCONFIRMED = "TX_UNCONFIRMED";

export type TxCommonKey = "txFailed" | "txExpired" | "txUnconfirmed";

export function txCommonKey(message: string): TxCommonKey | null {
  if (message === "TX_FAILED") return "txFailed";
  if (message === "TX_EXPIRED") return "txExpired";
  if (message === TX_UNCONFIRMED) return "txUnconfirmed";
  return null;
}

export type TxText = { key: string; values?: Record<string, string> };

/**
 * The text (a key under `tx`) for anything a wallet, the network or our own transaction code can throw, or null when the
 * message is already meant for people (translated API errors and errors thrown with a translated text). Internal codes
 * such as INSUFFICIENT_FUNDS and raw simulation logs must never be shown as they are (BUG-052).
 */
export function txText(message: string): TxText | null {
  if (message.startsWith("TX_REJECTED: ")) {
    const reason = message.slice(13);
    return reason.startsWith("The price moved") ? { key: "priceMoved" } : { key: "stopped", values: { reason } };
  }
  if (/\b(user|request|approval)\b.*\b(reject|denied|declin|cancell?ed)/i.test(message) || /^(plugin closed|rejected)/i.test(message)) return { key: "rejected" };
  if (message.startsWith("SIMULATION_FAILED")) return { key: "simulationFailed" };
  if (/failed to fetch|networkerror|load failed|failed to get (recent blockhash|latest blockhash|balance)|^4(03|29)\b|\b429\b/i.test(message)) return { key: "network" };
  switch (message) {
    case "TX_FAILED": return { key: "failed" };
    case "TX_EXPIRED": return { key: "expired" };
    case TX_UNCONFIRMED: return { key: "unconfirmed" };
    case "INSUFFICIENT_FUNDS": return { key: "insufficientFunds" };
    case "WALLET_NOT_CONNECTED": return { key: "walletRequired" };
    case "FEE_PAYER_MISMATCH":
    case "PAYER_MISMATCH": return { key: "otherWallet" };
    case "WALLET_CANNOT_SIGN": return { key: "cannotSign" };
    case "NO_DEVNET_POOL": return { key: "noDevnetPool" };
    case "NO_QUOTE": return { key: "noQuote" };
    case "LOOKUP_TABLE_MISSING": return { key: "network" };
    case "": return { key: "simulationFailed" };
    default: return null;
  }
}
