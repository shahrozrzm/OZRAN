/**
 * Server-side check of a "mint more" transaction (pure, unit-tested): the confirmed transaction must contain exactly
 * one top-level mint to this token, of exactly the recorded amount, signed by a mint authority from the user's wallets.
 */
export type ParsedIx = { program?: string; programId: string; parsed?: { type: string; info: Record<string, unknown> } };

export function checkMintMore(ixs: readonly ParsedIx[], a: { mint: string; amount: string; wallets: readonly string[] }): string | null {
  const mints = ixs.filter((ix) => (ix.program === "spl-token" || ix.program === "spl-token-2022") && (ix.parsed?.type === "mintToChecked" || ix.parsed?.type === "mintTo"));
  const ours = mints.filter((ix) => ix.parsed!.info.mint === a.mint);
  if (ours.length !== 1 || mints.length !== 1) return "Expected exactly one mint instruction for this token";
  const info = ours[0].parsed!.info;
  const amount = String((info.tokenAmount as { amount?: string } | undefined)?.amount ?? info.amount ?? "");
  if (amount !== a.amount) return "Minted amount differs from the recorded amount";
  if (typeof info.mintAuthority !== "string" || !a.wallets.includes(info.mintAuthority)) return "Mint authority is not one of your wallets";
  return null;
}
