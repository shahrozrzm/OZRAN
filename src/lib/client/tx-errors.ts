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
