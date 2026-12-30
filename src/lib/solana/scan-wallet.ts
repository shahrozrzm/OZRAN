import "server-only";
import { rpc } from "@/lib/server/rpc";
import { KNOWN_PROGRAMS, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "./constants";
import { getPrices } from "@/lib/market";
import { jupTokensByMints } from "@/lib/market/providers/jupiter";
import { cached } from "@/lib/market/cache";
import { serverEnv, type NetworkId } from "@/lib/env";

export interface Holding {
  mint: string;
  program: "SPL_TOKEN" | "TOKEN_2022";
  amount: string; // base units
  uiAmount: number;
  decimals: number;
  symbol: string | null;
  name: string | null;
  icon: string | null;
  priceUsd: number | null;
  valueUsd: number | null;
  likelyNft: boolean;
}

export interface WalletTx {
  signature: string;
  blockTime: number | null;
  success: boolean;
  feeLamports: number;
  kind: "transfer_in" | "transfer_out" | "swap" | "program" | "unknown";
  solChange: number; // lamports
  tokenChanges: { mint: string; change: number }[];
  programs: { id: string; name: string | null }[];
}

type ParsedTokenAccount = { pubkey: string; account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number; uiAmount: number | null } } } } } };

async function tokenAccounts(network: NetworkId, owner: string, programId: string) {
  const r = await rpc<{ value: ParsedTokenAccount[] }>(network, "getTokenAccountsByOwner", [owner, { programId }, { encoding: "jsonParsed", commitment: "confirmed" }]);
  return r.value.map((a) => ({ ...a.account.data.parsed.info, program: programId === TOKEN_2022_PROGRAM_ID ? ("TOKEN_2022" as const) : ("SPL_TOKEN" as const) }));
}

export async function scanWalletHoldings(address: string, network: NetworkId) {
  const [lamports, spl, t22] = await Promise.all([
    rpc<{ value: number }>(network, "getBalance", [address, { commitment: "confirmed" }]),
    tokenAccounts(network, address, TOKEN_PROGRAM_ID),
    tokenAccounts(network, address, TOKEN_2022_PROGRAM_ID),
  ]);
  const accounts = [...spl, ...t22].filter((a) => a.tokenAmount.amount !== "0");
  const mints = [...new Set(accounts.map((a) => a.mint))];

  // Prices and token info exist only for mainnet assets.
  let prices: Record<string, { usdPrice: number }> = {};
  let infos: Record<string, { symbol: string; name: string; icon: string | null }> = {};
  let pricing: "ok" | "unavailable" | "devnet" = network === "mainnet" ? "ok" : "devnet";
  if (network === "mainnet") {
    try {
      prices = await getPrices([NATIVE_MINT, ...mints.slice(0, 199)]);
      const valueOf = (m: string) => {
        const a = accounts.find((x) => x.mint === m);
        return (prices[m]?.usdPrice ?? 0) * (a?.tokenAmount.uiAmount ?? 0);
      };
      // Look up names for the most valuable mints first (Jupiter search accepts 100 mints per call).
      const byValue = [...mints].sort((a, b) => valueOf(b) - valueOf(a)).slice(0, 100).sort();
      // Names are only names: without them the prices are still right, and so is the total (BUG-123).
      const meta = await cached(`jup:mints:${byValue.join(",")}`, 300_000, () => jupTokensByMints(byValue)).catch(() => []);
      infos = Object.fromEntries(meta.map((m) => [m.id, { symbol: m.symbol, name: m.name, icon: m.icon }]));
    } catch {
      pricing = "unavailable";
    }
  }

  const holdings: Holding[] = accounts.map((a) => {
    const ui = a.tokenAmount.uiAmount ?? Number(a.tokenAmount.amount) / 10 ** a.tokenAmount.decimals;
    const p = prices[a.mint]?.usdPrice ?? null;
    return {
      mint: a.mint,
      program: a.program,
      amount: a.tokenAmount.amount,
      uiAmount: ui,
      decimals: a.tokenAmount.decimals,
      symbol: infos[a.mint]?.symbol ?? null,
      name: infos[a.mint]?.name ?? null,
      icon: infos[a.mint]?.icon ?? null,
      priceUsd: p,
      valueUsd: p != null ? p * ui : null,
      likelyNft: a.tokenAmount.decimals === 0 && a.tokenAmount.amount === "1",
    };
  });
  holdings.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1) || b.uiAmount - a.uiAmount);

  const sol = lamports.value / 1e9;
  const solPrice = prices[NATIVE_MINT]?.usdPrice ?? null;
  const solValue = solPrice != null ? sol * solPrice : null;
  const pricedTotal = holdings.reduce((s, h) => s + (h.valueUsd ?? 0), 0) + (solValue ?? 0);
  const unpriced = holdings.filter((h) => h.valueUsd == null && !h.likelyNft).length;

  return {
    address,
    network,
    lamports: lamports.value,
    sol,
    solPriceUsd: solPrice,
    solValueUsd: solValue,
    holdings,
    totalValueUsd: pricing === "ok" ? pricedTotal : null,
    unpricedCount: unpriced,
    pricing,
    nftCount: holdings.filter((h) => h.likelyNft).length,
    nftProvider: serverEnv().heliusApiKey ? "helius" : null,
  };
}

/**
 * One small look at an address, for the Telegram bot: null when it is no wallet (nothing there, a program, a pool, a token
 * account). It never lists the tokens: the answer for a big wallet can be megabytes.
 */
export async function peekWallet(address: string, network: NetworkId): Promise<{ sol: number; valueUsd: number | null; lastActivity: number | null } | null> {
  const [account, last, prices] = await Promise.all([
    rpc<{ value: { lamports: number; owner: string; space?: number } | null }>(network, "getAccountInfo", [address, { encoding: "base64", dataSlice: { offset: 0, length: 0 }, commitment: "confirmed" }]),
    rpc<{ blockTime: number | null }[]>(network, "getSignaturesForAddress", [address, { limit: 1 }]).catch(() => []),
    network === "mainnet" ? getPrices([NATIVE_MINT]).catch(() => null) : null,
  ]);
  const v = account.value;
  if (!v || v.owner !== SYSTEM_PROGRAM || v.space) return null;
  const sol = v.lamports / 1e9, price = prices?.[NATIVE_MINT]?.usdPrice;
  return { sol, valueUsd: price != null ? sol * price : null, lastActivity: last[0]?.blockTime ?? null };
}
const SYSTEM_PROGRAM = "11111111111111111111111111111111";

type RawTx = {
  blockTime: number | null;
  meta: {
    err: unknown;
    fee: number;
    preBalances: number[];
    postBalances: number[];
    preTokenBalances?: { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { uiAmount: number | null } }[];
    postTokenBalances?: { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { uiAmount: number | null } }[];
  } | null;
  transaction: { message: { accountKeys: { pubkey: string; signer: boolean }[]; instructions: { programId: string }[] } };
};

/** Pure classification of a parsed transaction from the wallet's point of view — unit-tested. */
export function classifyTx(signature: string, tx: RawTx, wallet: string): WalletTx {
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey);
  const idx = keys.indexOf(wallet);
  const meta = tx.meta;
  const feePayer = keys[0] === wallet;
  const solChange = meta && idx >= 0 ? meta.postBalances[idx] - meta.preBalances[idx] + (feePayer ? meta.fee : 0) : 0;
  const changes = new Map<string, number>();
  for (const b of meta?.postTokenBalances ?? []) if (b.owner === wallet) changes.set(b.mint, (changes.get(b.mint) ?? 0) + (b.uiTokenAmount.uiAmount ?? 0));
  for (const b of meta?.preTokenBalances ?? []) if (b.owner === wallet) changes.set(b.mint, (changes.get(b.mint) ?? 0) - (b.uiTokenAmount.uiAmount ?? 0));
  const tokenChanges = [...changes.entries()].filter(([, c]) => Math.abs(c) > 1e-12).map(([mint, change]) => ({ mint, change }));
  const programs = [...new Set(tx.transaction.message.instructions.map((i) => i.programId))].map((id) => ({ id, name: KNOWN_PROGRAMS[id] ?? null }));

  const ins = tokenChanges.filter((c) => c.change > 0).length + (solChange > 5000 ? 1 : 0);
  const outs = tokenChanges.filter((c) => c.change < 0).length + (solChange < -5000 ? 1 : 0);
  const onlyTransfers = programs.every((p) => ["11111111111111111111111111111111", TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", "ComputeBudget111111111111111111111111111111", "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"].includes(p.id));
  const kind: WalletTx["kind"] = ins > 0 && outs > 0 ? "swap" : onlyTransfers && ins > 0 ? "transfer_in" : onlyTransfers && outs > 0 ? "transfer_out" : programs.length ? "program" : "unknown";
  return { signature, blockTime: tx.blockTime, success: !meta?.err, feeLamports: meta?.fee ?? 0, kind, solChange, tokenChanges, programs };
}

export async function scanWalletTransactions(address: string, network: NetworkId, opts: { limit?: number; before?: string } = {}) {
  const limit = Math.min(opts.limit ?? 20, 40);
  const sigs = await rpc<{ signature: string; blockTime: number | null; err: unknown }[]>(network, "getSignaturesForAddress", [address, { limit, ...(opts.before ? { before: opts.before } : {}) }]);
  const out: WalletTx[] = [];
  const queue = [...sigs];
  const worker = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const tx = await rpc<RawTx | null>(network, "getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]).catch(() => null);
      out.push(tx ? classifyTx(s.signature, tx, address) : { signature: s.signature, blockTime: s.blockTime, success: !s.err, feeLamports: 0, kind: "unknown", solChange: 0, tokenChanges: [], programs: [] });
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  out.sort((a, b) => (b.blockTime ?? 0) - (a.blockTime ?? 0));
  return { items: out, nextBefore: sigs.length === limit ? sigs[sigs.length - 1].signature : null, signatureCount: sigs.length };
}

export async function walletFirstActivity(address: string, network: NetworkId) {
  const sigs = await rpc<{ signature: string; blockTime: number | null }[]>(network, "getSignaturesForAddress", [address, { limit: 1000 }]);
  const oldest = sigs[sigs.length - 1];
  return oldest ? { blockTime: oldest.blockTime, exact: sigs.length < 1000, recentCount: sigs.length, recentTimes: sigs.map((s) => s.blockTime).filter((t): t is number => t != null) } : null;
}
