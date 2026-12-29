/**
 * Refusals of our own server that anyone can meet while trading or using a vault, and the text for each (under
 * `errors.api.refusals`). The server's sentences are English only (BUG-129). tests/unit/refusals.test.ts checks that
 * every sentence here is still one the server says.
 */
export const REFUSALS = {
  "Jupiter could not simulate this swap for your wallet (insufficient balance or an expired route). Refresh the quote and try again.": "swapNotSimulated",
  "The swap failed on-chain. No tokens were exchanged; only the network fee was charged.": "swapFailedOnChain",
  "This transaction was already recorded": "alreadyRecorded",
  "This wallet is not linked to your account. Link it in Settings → Wallet first.": "walletNotLinked",
  "Use a wallet linked to your account": "walletNotLinked",
  "This wallet is not a member of the multisig": "notMember",
  "None of your linked wallets is a member of this multisig": "notMember",
  "This member cannot create proposals": "memberCannotPropose",
  "This member cannot vote": "memberCannotVote",
  "This member cannot execute": "memberCannotExecute",
  "This proposal is too large to carry out here. Use the Squads app (app.squads.so) with the same wallet.": "vaultTooLarge",
  "No Squads v4 multisig found at this address on this network": "noMultisig",
  "Not a Squads v4 multisig on this network": "noMultisig",
  "This vault is already registered": "vaultKnown",
  "This address is already registered": "vaultKnown",
  "Vault limit reached (25)": "vaultLimit",
} as const;

export const refusalKey = (message: string): (typeof REFUSALS)[keyof typeof REFUSALS] | null => (Object.hasOwn(REFUSALS, message) ? REFUSALS[message as keyof typeof REFUSALS] : null);
