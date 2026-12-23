import "server-only";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { publicEnv } from "@/lib/env";
import { decodeMetadata, metadataPda } from "@/lib/solana/metaplex";
import { getPairs } from "@/lib/market";
import { fetchJson, ProviderError } from "@/lib/market/http";
import { GT_ACCEPT } from "@/lib/market/gt-ohlcv";
import { jupQuote } from "@/lib/trade/jupiter";
import { NATIVE_MINT } from "@/lib/solana/constants";
import { rpc } from "./rpc";
import { OZRN_MINT, OZRN_SYMBOL, PRE_LAUNCH_CHECKS, tradingOpen, type OzrnChecks, type OzrnOnChain, type OzrnState, type OzrnTrade } from "@/lib/ozrn";

type ParsedMint = { value: { owner: string; data: { parsed?: { type: string; info: { decimals: number; supply: string; mintAuthority: string | null; freezeAuthority: string | null; extensions?: { extension: string; state?: Record<string, unknown> }[] } } } } | null };

/** The mint as Mainnet has it now: the source of truth for every on-chain field on the page. null = no such mint. */
export async function readOzrnMint(mint: string): Promise<OzrnOnChain | null> {
  const acc = (await rpc<ParsedMint>("mainnet", "getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "finalized" }])).value;
  const info = acc?.data.parsed?.type === "mint" ? acc.data.parsed.info : null;
  const program = acc?.owner === TOKEN_PROGRAM_ID.toBase58() ? "SPL_TOKEN" : acc?.owner === TOKEN_2022_PROGRAM_ID.toBase58() ? "TOKEN_2022" : null;
  if (!info || !program) return null;
  const base = { program, decimals: info.decimals, supply: info.supply, mintAuthority: info.mintAuthority, freezeAuthority: info.freezeAuthority } as const;
  const ext = info.extensions?.find((e) => e.extension === "tokenMetadata")?.state as { name?: string; symbol?: string; uri?: string; updateAuthority?: string | null } | undefined;
  if (ext) return { ...base, name: ext.name ?? null, symbol: ext.symbol ?? null, uri: ext.uri ?? null, updateAuthority: ext.updateAuthority ?? null };
  const md = (await rpc<{ value: { data: [string, string] } | null }>("mainnet", "getAccountInfo", [metadataPda(new PublicKey(mint)).toBase58(), { encoding: "base64", commitment: "finalized" }])).value;
  if (!md) return { ...base, name: null, symbol: null, uri: null, updateAuthority: null };
  const d = decodeMetadata(Buffer.from(md.data[0], "base64"));
  return { ...base, name: d.name, symbol: d.symbol, uri: d.uri, updateAuthority: d.isMutable ? d.updateAuthority : null };
}

/** The checks from what was read; `undefined` = that read failed. Pure, exported for tests. */
export function evaluateOzrn(p: {
  mint: string | null; mainnet: boolean; authorized: boolean;
  onChain: OzrnOnChain | null | undefined; poolLiquidityUsd: number | null | undefined; route: boolean | undefined;
}): OzrnChecks {
  if (!p.mint) return { ...PRE_LAUNCH_CHECKS, mainnet: p.mainnet, authorized: p.authorized };
  const oc = p.onChain;
  const chain = (f: (m: OzrnOnChain) => boolean) => (oc === undefined ? null : !!oc && f(oc));
  return {
    mintSet: true, mainnet: p.mainnet, authorized: p.authorized,
    mintOnChain: chain(() => true),
    metadata: chain((m) => m.symbol?.trim() === OZRN_SYMBOL),
    noMintAuthority: chain((m) => m.mintAuthority === null),
    noFreezeAuthority: chain((m) => m.freezeAuthority === null),
    pool: p.poolLiquidityUsd === undefined ? null : (p.poolLiquidityUsd ?? 0) > 0,
    route: p.route === undefined ? null : p.route,
  };
}

/** Can 0.01 SOL be swapped for it right now? A refused quote (4xx) means no route; anything else is "unknown". */
async function hasRoute(mint: string): Promise<boolean> {
  try {
    const q = await jupQuote({ inputMint: NATIVE_MINT, outputMint: mint, amount: "10000000", slippageBps: 100 });
    return q.outputMint === mint && BigInt(q.outAmount) > 0n;
  } catch (e) {
    if (e instanceof ProviderError && e.status >= 400 && e.status < 500 && e.status !== 429) return false;
    throw e;
  }
}

const orUndefined = <T,>(p: Promise<T>) => p.catch(() => undefined);

export async function ozrnState(mint: string | null = OZRN_MINT): Promise<OzrnState> {
  const authorized = process.env.OZRN_TRADING_ENABLED === "true";
  const config = { mint, mainnet: publicEnv.mainnetEnabled, authorized };
  const checkedAt = new Date().toISOString();
  if (!mint) {
    const checks = evaluateOzrn({ ...config, onChain: null, poolLiquidityUsd: null, route: false });
    return { mint: null, checks, tradingOpen: tradingOpen(checks), onChain: null, checkedAt };
  }
  const [onChain, pairs, route] = await Promise.all([orUndefined(readOzrnMint(mint)), orUndefined(getPairs(mint)), orUndefined(hasRoute(mint))]);
  const checks = evaluateOzrn({ ...config, onChain, poolLiquidityUsd: pairs ? Math.max(0, ...pairs.pairs.map((x) => x.liquidityUsd ?? 0)) : undefined, route });
  return { mint, checks, tradingOpen: tradingOpen(checks), onChain: onChain ?? null, checkedAt };
}

type GtTrades = { data?: { attributes?: { tx_hash?: string; tx_from_address?: string; kind?: string; from_token_amount?: string; to_token_amount?: string; volume_in_usd?: string; block_timestamp?: string } }[] };

/** Rows with a missing or odd field are dropped, never filled in. Exported for tests. */
export function parseTrades(body: GtTrades): OzrnTrade[] {
  return (body.data ?? []).flatMap(({ attributes: a }) => {
    if (!a?.tx_hash || !a.tx_from_address || !a.block_timestamp || (a.kind !== "buy" && a.kind !== "sell")) return [];
    const amount = Number(a.kind === "buy" ? a.to_token_amount : a.from_token_amount);
    const usd = Number(a.volume_in_usd ?? NaN);
    if (!Number.isFinite(amount) || Number.isNaN(Date.parse(a.block_timestamp))) return [];
    return [{ signature: a.tx_hash, kind: a.kind, amount, usd: Number.isFinite(usd) ? usd : null, wallet: a.tx_from_address, time: a.block_timestamp }];
  });
}

export async function ozrnTrades(mint: string): Promise<{ pool: string | null; trades: OzrnTrade[] }> {
  const pool = (await getPairs(mint)).pairs[0]?.pairAddress ?? null;
  if (!pool) return { pool: null, trades: [] };
  const url = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/trades?token=${mint}`;
  return { pool, trades: parseTrades(await fetchJson<GtTrades>("geckoterminal", url, { headers: { Accept: GT_ACCEPT } })).slice(0, 25) };
}
