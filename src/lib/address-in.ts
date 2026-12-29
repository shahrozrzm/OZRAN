/** The Solana address in what somebody pasted: the address itself, or a link that holds one (Solscan, pump.fun, OZRAN). */
export function addressIn(pasted: string): string | null {
  return pasted.match(/(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/)?.[0] ?? null;
}
