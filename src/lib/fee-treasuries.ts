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
  if (list.length > 0 && !list.includes(treasury)) throw new Error("The OZRAN fee goes to an address this app does not know");
}
