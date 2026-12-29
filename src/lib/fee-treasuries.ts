/**
 * The fee treasuries baked into the app at build time (from the GitHub variables PLATFORM_FEE_TREASURY and
 * FEE_TREASURY_ALLOWLIST). The browser refuses to sign a platform-fee transfer to any other address, so changing a fee
 * row in the database, or an admin account being taken over, cannot redirect fees. Empty (local development): no check.
 */
export function bakedFeeTreasuries(raw: string | undefined = process.env.NEXT_PUBLIC_FEE_TREASURIES): string[] {
  return (raw ?? "").split(",").map((s) => s.trim()).filter((s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s));
}

/** Throws unless `treasury` is one of the baked-in treasuries (or none are baked in). */
export function assertBakedTreasury(treasury: string, list = bakedFeeTreasuries()): void {
  if (list.length > 0 && !list.includes(treasury)) throw new Error("TX_REJECTED: The OZRAN fee goes to an address this app does not know");
}

/**
 * A fee the server asks for, checked in the browser before the wallet opens: never more than the amount the person agreed
 * to on the page, and only to a treasury this app was built with. Returns null when there is nothing to pay.
 */
export function agreedFee(fee: { lamports: string; treasury: string | null }, agreed: bigint, list = bakedFeeTreasuries()): { lamports: bigint; treasury: string } | null {
  const lamports = BigInt(fee.lamports);
  if (lamports <= 0n || !fee.treasury) return null;
  if (lamports > agreed) throw new Error("TX_REJECTED: The OZRAN fee is higher than the amount shown");
  assertBakedTreasury(fee.treasury, list);
  return { lamports, treasury: fee.treasury };
}
