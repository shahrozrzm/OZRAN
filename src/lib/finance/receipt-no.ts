/**
 * Receipt numbers as people see them (CR-13). Real payments have a series of their own without gaps, OZR-000001 upwards;
 * payments in test SOL are marked TEST, so they can never be taken for income.
 */
export type NumberedReceipt = { network: "devnet" | "mainnet"; number: number; mainnetNumber: number | null };

const six = (n: number) => String(n).padStart(6, "0");
export const receiptNo = (r: NumberedReceipt) => (r.network === "mainnet" ? `OZR-${six(r.mainnetNumber ?? 0)}` : `TEST-${six(r.number)}`);

/** "OZR-000012", "ozr 12" or "TEST-87" as the columns to look in; null when the text is no receipt number. */
export function parseReceiptNo(text: string): { network: "mainnet"; mainnetNumber: number } | { network: "devnet"; number: number } | null {
  const m = /^(OZR|TEST)[-\s]?0*(\d{1,9})$/i.exec(text.trim());
  if (!m) return null;
  const n = Number(m[2]);
  return m[1].toUpperCase() === "OZR" ? { network: "mainnet", mainnetNumber: n } : { network: "devnet", number: n };
}
