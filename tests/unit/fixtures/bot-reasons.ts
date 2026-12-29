/** Every `stop(...)` text in src/lib/vault/executor.ts and src/lib/swig/executor.ts, with sample values. */
export const FAILURE_REASONS = [
  "the vault program is not available here",
  "the vault changed (executor)",
  "the wallet's roles changed (noExecutorRole)",
  "the OZRAN fee is not set up on this network yet",
  "turn automation on again to accept the updated terms",
  "the OZRAN fee (0.5%) is above what you accepted; turn automation on again to accept it",
  "3 failed trades in a row",
  "daily loss limit reached (20% in 24 h)",
];
