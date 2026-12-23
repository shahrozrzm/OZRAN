import { NATIVE_MINT } from "@/lib/solana/constants";

/** Coins used to pay with. A pair's market is the other side: SOL to JUP shows JUP. */
const QUOTE = new Set([NATIVE_MINT, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);

export const marketOf = (from: string, to: string) => (!QUOTE.has(to) ? to : !QUOTE.has(from) ? from : NATIVE_MINT);
