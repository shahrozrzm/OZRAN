export const NATIVE_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT_MAINNET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_MINT_DEVNET = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
export const USDT_MINT_MAINNET = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const METADATA_PROGRAM_ID = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s";
export const SQUADS_V4_PROGRAM_ID = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf";
export const LAMPORTS_PER_SOL = 1_000_000_000;
/** What the network takes for every signature of a transaction, also when the transaction fails. */
export const SIGNATURE_LAMPORTS = 5_000n;
/**
 * Solana's deposit (rent) for an account of `size` bytes, which the network keeps while the account exists: a rate per
 * byte, plus 128 bytes for the account itself. The rate was read from Devnet and Mainnet on 2026-12-25; it was 6,960
 * before. Where the exact amount matters, ask the network (getMinimumBalanceForRentExemption) and use this only as a guess.
 */
export const RENT_LAMPORTS_PER_BYTE = 2_575;
export const rentExempt = (size: number) => BigInt((size + 128) * RENT_LAMPORTS_PER_BYTE);

export const KNOWN_PROGRAMS: Record<string, string> = {
  "11111111111111111111111111111111": "System Program",
  [TOKEN_PROGRAM_ID]: "SPL Token",
  [TOKEN_2022_PROGRAM_ID]: "Token-2022",
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: "Associated Token Account",
  [METADATA_PROGRAM_ID]: "Metaplex Token Metadata",
  ComputeBudget111111111111111111111111111111: "Compute Budget",
  MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: "Memo",
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: "Jupiter Aggregator v6",
  jupoNjAxXgZ4rjzxzPMP4oxduvQsQtZzyknqvzYNrnu: "Jupiter Limit Order",
  j1o2qRpjcyUwEvwtcfhEQefh773ZgjxcVRry7LDqg5X: "Jupiter Limit Order v2",
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": "Raydium AMM v4",
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: "Raydium CLMM",
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: "Raydium CPMM",
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: "Orca Whirlpools",
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: "Meteora DLMM",
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": "Pump.fun",
  [SQUADS_V4_PROGRAM_ID]: "Squads v4",
  Stake11111111111111111111111111111111111111: "Stake Program",
  Vote111111111111111111111111111111111111111: "Vote Program",
};

export function explorerUrl(kind: "tx" | "address" | "token", value: string, network: "devnet" | "mainnet") {
  const cluster = network === "devnet" ? "?cluster=devnet" : "";
  const path = kind === "tx" ? "tx" : "address";
  return `https://explorer.solana.com/${path}/${value}${cluster}`;
}

export function solscanUrl(kind: "tx" | "address" | "token", value: string, network: "devnet" | "mainnet") {
  const cluster = network === "devnet" ? "?cluster=devnet" : "";
  const path = kind === "tx" ? "tx" : kind === "token" ? "token" : "account";
  return `https://solscan.io/${path}/${value}${cluster}`;
}

/**
 * Price per compute unit on Mainnet, in millionths of a lamport, for transactions a second key signs before the wallet
 * sees them (a new token, a new vault). A wallet cannot add its own priority fee to those, and without one they can expire
 * when the network is busy (BUG-121). With PRIORITY_UNITS it is 0.00002 SOL.
 */
export const PRIORITY_MICRO_LAMPORTS = 100_000;
export const PRIORITY_UNITS = 200_000;
export const PRIORITY_LAMPORTS = (BigInt(PRIORITY_MICRO_LAMPORTS) * BigInt(PRIORITY_UNITS)) / 1_000_000n;
