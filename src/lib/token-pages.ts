import type { Indicator } from "@/lib/solana/scan-token";
import data from "@/data/token-checks.json";

/**
 * Well-known Solana tokens with a public page of their own (/token/<address>). The facts come from OZRAN's own scanner:
 * scripts/refresh-token-checks.mts writes src/data/token-checks.json, and every deployment refreshes it. The pages are
 * built from that file, so a search engine that reads all of them costs the server and the providers nothing.
 *
 * Chosen by hand: verified, traded, asked about. No tokenized shares, no lending receipts, no gambling tokens. A page
 * is no recommendation, and nobody can pay for one.
 */
export type TokenKind = "stable" | "staked" | "bridged" | "token";
const LIST: Record<TokenKind, string[]> = {
  stable: [
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
    "DEkqHyPN7GMRJ5cArtQFAWefqbZb33Hyf6s5iCwjEonT", "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr", "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH", "JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD",
  ],
  bridged: [
    "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", "A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS", "98sMhvDwXj1RQi5c5Mndm3vPe9cBqPrbLaufMXFNMh5g", "J3NKxxXZcnNiMjKw9hYb2K4LUxgwB6t1FtPtQVsv3KFr",
  ],
  staked: [
    "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v", "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", "he1iusmfkpAdwvxLNGV8Y1iSbj4rUy6yMhEA3fotn9A", "pSo1f9nQXWgXibFtKf7NWYxb5enAM4qfP6UJSiXRQfL", "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm",
  ],
  token: [
    "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn", "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv", "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN",
    "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5", "ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82",
    "2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump", "CzLSujWBLFsSjncfkh59rUFqvafWcY5tzedWJSuypump", "ED5nyyWEzpPPiWimP8vYm7sD7TD3LAt3Q3gRTWHzPJBY", "Df6yfrKC8kZE3KNkrHERKzAetSxbrWeniQfyJY4Jpump", "63LfDmNb3MQ8mw9MtZ2To9bEA2M71kZUUGq5tiJxcqj9", "Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk",
    "5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2", "Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump", "FUAfBo2jgks6gB4Z4LfZkqSZgzNucisEHqnNebaRxM1P", "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS", "METvsvVRapdj9cFLzq4Tr43xK4tAjQfwX76z3n6mWQL", "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
    "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", "CLoUDKc4Ane7HeQcPpE3YHnznRxhMimJ4MyaUqyHFzAu", "METAwkXcqyXKy1AtsSgJ8JiUHwGCafnZL38n3vYmeta", "METAewgxyPbgwsseH8T16a39CQ5VyVxZi9zXiDPY18m", "DBRiDgJAMsM95moTzJs7M9LnkGErpbv9v6CUR1DXnUu5", "J6pQQ3FAcJQeWPPGppWRb4nM8jU3wLyYbRrLh7feMfvd",
    "BPxxfRCXkUVhig4HS1Lh7kZqV6SPJhzfEk4x6fVBjPCy", "oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp", "SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3", "hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux", "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof", "Grass7B4RdKfBCjTKgSqnXkqjwiGvQyFbuSCUJr3XXjs", "85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ",
  ],
};

export interface TokenCheck {
  mint: string; name: string; symbol: string; program: "SPL_TOKEN" | "TOKEN_2022"; decimals: number; supply: string;
  indicators: Pick<Indicator, "key" | "level" | "value">[]; checkedAt: string;
}

export const TOKEN_KINDS = Object.keys(LIST) as TokenKind[];
export const LISTED_MINTS = TOKEN_KINDS.flatMap((k) => LIST[k]);
export const kindOf = (mint: string) => TOKEN_KINDS.find((k) => LIST[k].includes(mint));

const checks = data as TokenCheck[];
const byMint = new Map(checks.map((c) => [c.mint, c]));
/** Only tokens with a finished check, in the order of the list. */
export const TOKEN_CHECKS = LISTED_MINTS.flatMap((m) => byMint.get(m) ?? []);
export const tokenCheck = (mint: string) => byMint.get(mint);

/** What a new scan may replace: the same token, and nothing that was readable before is missing now. */
export function better(next: TokenCheck, prev: TokenCheck | undefined): boolean {
  const unread = (c: TokenCheck) => c.indicators.filter((i) => i.level === "unknown").length;
  return !!next.name && !!next.symbol && next.indicators.length > 3 && (!prev || unread(next) <= unread(prev));
}
