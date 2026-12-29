import "server-only";
import { PublicKey } from "@solana/web3.js";
import { rpc } from "@/lib/server/rpc";
import { scanToken } from "@/lib/solana/scan-token";
import { CPMM, decodePool } from "@/lib/solana/cpmm";
import type { NetworkId } from "@/lib/env";
import { trustScore, type OzranFacts, type TrustResult } from "./score";

/**
 * Builds the Trust Score report for one mint. Reuses the token scanner (one place reads mint, metadata, holders,
 * creation and market data) and adds two on-chain reads the scanner does not do:
 *  - the creator: fee payer of the mint's first transaction, only when that transaction is known exactly;
 *  - LP burn: for Raydium CPMM pools listed for the token (checked against the pool program on chain).
 * Any extra read that fails is reported as unavailable; it never fails the whole report.
 */
export interface TrustReport extends TrustResult {
  network: NetworkId;
  mint: string;
  name: string | null;
  symbol: string | null;
  icon: string | null;
  program: "SPL_TOKEN" | "TOKEN_2022";
  decimals: number;
  supply: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  extensions: string[];
  holders: { address: string; owner: string | null; percent: number; ownerIsProgram: boolean }[];
  creator: string | null;
  createdAt: number | null;
  createdExact: boolean;
  market: { priceUsd: number | null; liquidityUsd: number | null; marketCapUsd: number | null; fdvUsd: number | null; volume24h: number | null; holders: number | null } | null;
  pools: { dex: string; pairAddress: string; liquidityUsd: number | null; url: string }[];
  lp: { pools: number; burnedPct: number; pool: string } | null;
  limitations: string[];
  /** The OZRAN facts the score used (null when not loaded or not an OZRAN token). */
  ozran: OzranFacts | null;
  fetchedAt: string;
}

const MIN_LOCKED_LP = 100n; // CPMM keeps 100 LP units unminted at creation; that is not a burn (see lpStatus in cpmm.ts)

async function creatorOf(network: NetworkId, signature: string): Promise<string | null> {
  const tx = await rpc<{ transaction: { message: { accountKeys: { pubkey: string; signer: boolean }[] } } } | null>(
    network, "getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }],
  );
  return tx?.transaction.message.accountKeys.find((k) => k.signer)?.pubkey ?? null;
}

async function cpmmLpBurn(network: NetworkId, pairs: string[]): Promise<TrustReport["lp"]> {
  if (network !== "mainnet" || pairs.length === 0) return null;
  const accs = await rpc<{ value: ({ owner: string; data: [string, string] } | null)[] }>(network, "getMultipleAccounts", [pairs, { encoding: "base64" }]);
  const program = CPMM.mainnet.programId.toBase58();
  const pools = accs.value.flatMap((a, i) => (a && a.owner === program ? [decodePool(new PublicKey(pairs[i]), Buffer.from(a.data[0], "base64"), "mainnet")] : []));
  if (pools.length === 0) return null;
  const deepest = pools[0]; // pairs arrive deepest first
  const supply = await rpc<{ value: { amount: string } }>(network, "getTokenSupply", [deepest.lpMint.toBase58()]);
  const circulating = BigInt(supply.value.amount);
  const burned = deepest.lpSupply > circulating + MIN_LOCKED_LP ? deepest.lpSupply - circulating - MIN_LOCKED_LP : 0n;
  const burnedPct = deepest.lpSupply > 0n ? Number((burned * 10_000n) / deepest.lpSupply) / 100 : 0;
  return { pools: pools.length, burnedPct, pool: deepest.address.toBase58() };
}

/** Loads OZRAN launchpad facts (curve LP, vesting locks, creator record); passed in so this module stays DB-free. */
export type OzranLoader = (mint: string, network: NetworkId, creator: string | null, nowSec: number) => Promise<OzranFacts | null>;

export async function analyzeToken(mint: string, network: NetworkId, nowSec = Math.floor(Date.now() / 1000), opts: { ozran?: OzranLoader } = {}): Promise<TrustReport> {
  const s = await scanToken(mint, network);
  const limitations = [...s.limitations];

  let creator: string | null = null;
  if (s.creation?.exact) {
    creator = await creatorOf(network, s.creation.signature).catch(() => { limitations.push("creator"); return null; });
  }
  const pairs = [...s.pairs].sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
  const lp = await cpmmLpBurn(network, pairs.slice(0, 5).map((p) => p.pairAddress)).catch(() => { limitations.push("lp"); return null; });

  const ozran = opts.ozran ? await opts.ozran(mint, network, creator, nowSec).catch(() => { limitations.push("ozran"); return null; }) : null;

  const liquidityUsd = s.market?.liquidity ?? (pairs.length ? pairs.reduce((a, p) => a + (p.liquidityUsd ?? 0), 0) : null);
  const market = network === "mainnet" && (s.market || pairs.length)
    ? { liquidityUsd, marketCapUsd: s.market?.marketCap ?? null, holders: s.market?.holders ?? null, buys24h: s.market?.buys24h ?? null, sells24h: s.market?.sells24h ?? null, organicScore: s.market?.organicScore ?? null }
    : null;
  const holdersKnown = !s.limitations.includes("holders");
  const result = trustScore({
    network, program: s.program, mintAuthority: s.mintAuthority, freezeAuthority: s.freezeAuthority, extensions: s.extensions, extensionUse: s.extensionUse,
    metadata: s.metadata ? { source: s.metadata.source, isMutable: s.metadata.isMutable } : null,
    holders: holdersKnown ? s.holders : null, creation: s.creation, creator, market, lp: lp ? { pools: lp.pools, burnedPct: lp.burnedPct } : null, ozran, nowSec,
  });

  return {
    ...result,
    network, mint, program: s.program, decimals: s.decimals, supply: s.supply,
    name: s.metadata?.name || s.market?.name || null, symbol: s.metadata?.symbol || s.market?.symbol || null, icon: s.market?.icon ?? null,
    mintAuthority: s.mintAuthority, freezeAuthority: s.freezeAuthority, extensions: s.extensions,
    holders: holdersKnown ? s.holders.map(({ address, owner, percent, ownerIsProgram }) => ({ address, owner, percent, ownerIsProgram })) : [],
    creator, createdAt: s.creation?.blockTime ?? null, createdExact: !!s.creation?.exact,
    market: network === "mainnet" && s.market
      ? { priceUsd: s.market.priceUsd, liquidityUsd, marketCapUsd: s.market.marketCap, fdvUsd: s.market.fdv, volume24h: s.market.volume24h, holders: s.market.holders }
      : network === "mainnet" && pairs.length ? { priceUsd: pairs[0].priceUsd, liquidityUsd, marketCapUsd: null, fdvUsd: null, volume24h: null, holders: null } : null,
    pools: pairs.slice(0, 5).map((p) => ({ dex: p.dex, pairAddress: p.pairAddress, liquidityUsd: p.liquidityUsd, url: p.url })),
    lp, ozran, limitations: [...new Set(limitations)], fetchedAt: new Date(nowSec * 1000).toISOString(),
  };
}
