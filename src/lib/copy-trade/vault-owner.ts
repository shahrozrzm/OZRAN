/** The account's vault automation is on for a different wallet than the one connected now. */
export function runsElsewhere(auto: { enabled: boolean; ownerWallet: string } | null | undefined, connected: string | null): boolean {
  return !!(auto?.enabled && connected && auto.ownerWallet !== connected);
}
