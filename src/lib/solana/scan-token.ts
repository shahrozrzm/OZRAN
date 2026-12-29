import "server-only";
import { PublicKey } from "@solana/web3.js";
import { rpc } from "@/lib/server/rpc";
import { decodeMetadata, metadataPda, type DecodedMetadata } from "./metaplex";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "./constants";
import { getPairs, getToken } from "@/lib/market";
import type { NetworkId } from "@/lib/env";
import type { MarketPair, MarketToken } from "@/lib/market/types";

export type IndicatorLevel = "ok" | "info" | "caution" | "warning" | "unknown";
export interface Indicator { key: string; level: IndicatorLevel; value?: string | number | null; detail?: Record<string, string | number> }

interface ParsedMint {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  decimals: number;
  supply: string;
  isInitialized: boolean;
  extensions?: { extension: string; state?: Record<string, unknown> }[];
}

export interface TokenScan {
  network: NetworkId;
  mint: string;
  program: "SPL_TOKEN" | "TOKEN_2022";
  decimals: number;
  supply: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  metadata: (Partial<DecodedMetadata> & { source: "metaplex" | "token2022" | "none" }) | null;
  extensions: string[];
  /** Extensions the mint has but that do nothing today (see extensionUse). Not named here: in use. */
  extensionUse?: Record<string, ExtensionUse>;
  creation: { signature: string; blockTime: number | null; exact: boolean } | null;
  holders: { address: string; owner: string | null; amount: string; percent: number; ownerIsProgram: boolean }[];
  top10Percent: number | null;
  market: MarketToken | null;
  pairs: MarketPair[];
  indicators: Indicator[];
  summary: { warnings: number; cautions: number; unknowns: number };
  limitations: string[];
  scannedAt: string;
}

/** "idle": does nothing today, somebody can still turn it on. "off": nobody can. */
export type ExtensionUse = "active" | "idle" | "off";

/**
 * Having an extension is not the same as using it: many dollar tokens carry a transfer hook without a program and a
 * transfer fee of zero. A state that cannot be read counts as in use, never as harmless.
 */
export function extensionUse(name: string, state: Record<string, unknown> | undefined, freezeAuthority: string | null): ExtensionUse {
  if (!state) return "active";
  const rest = (authority: unknown): ExtensionUse => (authority ? "idle" : "off");
  if (name === "transferHook" && "programId" in state) return state.programId ? "active" : rest(state.authority);
  if (name === "transferFeeConfig" && state.newerTransferFee && state.olderTransferFee) {
    const charges = [state.newerTransferFee, state.olderTransferFee].some((f) => {
      const { transferFeeBasisPoints: bps, maximumFee: max } = f as { transferFeeBasisPoints?: unknown; maximumFee?: unknown };
      return Number(bps) !== 0 && Number(max) !== 0;
    });
    return charges ? "active" : rest(state.transferFeeConfigAuthority);
  }
  if (name === "defaultAccountState" && state.accountState === "initialized") return rest(freezeAuthority);
  if (name === "permanentDelegate" && "delegate" in state) return state.delegate ? "active" : "off";
  if (name === "mintCloseAuthority" && "closeAuthority" in state) return state.closeAuthority ? "active" : "off";
  return "active";
}

export class NotAMintError extends Error {}

/** Pure risk evaluation — unit-tested. Never returns a "safe" verdict, only indicators. */
export function evaluateIndicators(s: Omit<TokenScan, "indicators" | "summary" | "limitations" | "scannedAt">): Indicator[] {
  const ind: Indicator[] = [];
  ind.push({ key: "mintAuthority", level: s.mintAuthority ? "warning" : "ok", value: s.mintAuthority });
  ind.push({ key: "freezeAuthority", level: s.freezeAuthority ? "warning" : "ok", value: s.freezeAuthority });

  // null: the request failed. That says nothing about the token.
  if (!s.metadata) ind.push({ key: "metadata", level: "unknown" });
  else if (s.metadata.source === "none") ind.push({ key: "metadata", level: "caution", value: null });
  else ind.push({ key: "metadataMutable", level: s.metadata.isMutable ? "caution" : "ok", value: s.metadata.updateAuthority ?? null });

  const risky: Record<string, IndicatorLevel> = { permanentDelegate: "warning", transferHook: "warning", transferFeeConfig: "caution", defaultAccountState: "caution", nonTransferable: "caution", mintCloseAuthority: "caution", confidentialTransferMint: "info", interestBearingConfig: "info" };
  const idle: Record<string, IndicatorLevel> = { transferHook: "caution", transferFeeConfig: "info", defaultAccountState: "info" };
  for (const e of s.extensions) {
    const use = s.extensionUse?.[e] ?? "active";
    if (risky[e] && use !== "off") ind.push({ key: `ext_${e}`, level: (use === "idle" && idle[e]) || risky[e] });
  }

  if (s.top10Percent == null) ind.push({ key: "concentration", level: "unknown" });
  else ind.push({ key: "concentration", level: s.top10Percent > 50 ? "warning" : s.top10Percent > 25 ? "caution" : "ok", value: Number(s.top10Percent.toFixed(2)) });

  const largest = s.holders.find((h) => !h.ownerIsProgram);
  if (largest && largest.percent > 20) ind.push({ key: "singleHolder", level: "warning", value: Number(largest.percent.toFixed(2)) });

  const liq = s.market?.liquidity ?? (s.pairs.length ? s.pairs.reduce((a, p) => a + (p.liquidityUsd ?? 0), 0) : null);
  if (liq == null) ind.push({ key: "liquidity", level: "unknown" });
  else ind.push({ key: "liquidity", level: liq < 10_000 ? "warning" : liq < 100_000 ? "caution" : "ok", value: Math.round(liq) });

  if (s.creation?.blockTime) {
    const ageDays = (Date.now() / 1000 - s.creation.blockTime) / 86400;
    // When >1000 signatures exist we only know a lower bound for the age: never flag it as "new".
    if (s.creation.exact) ind.push({ key: "age", level: ageDays < 2 ? "caution" : "info", value: Math.floor(ageDays) });
    else if (ageDays >= 1) ind.push({ key: "ageAtLeast", level: "info", value: Math.floor(ageDays) });
  }
  if (s.market?.organicScore != null) ind.push({ key: "organic", level: s.market.organicScore < 20 ? "caution" : "info", value: Math.round(s.market.organicScore) });
  return ind;
}

function decodeBase64(b: string) {
  return Buffer.from(b, "base64");
}

export async function scanToken(mintStr: string, network: NetworkId): Promise<TokenScan> {
  const mint = new PublicKey(mintStr);
  const acc = await rpc<{ value: { owner: string; data: { parsed?: { type: string; info: ParsedMint } } } | null }>(network, "getAccountInfo", [mintStr, { encoding: "jsonParsed", commitment: "confirmed" }]);
  const v = acc.value;
  if (!v || ![TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].includes(v.owner) || v.data.parsed?.type !== "mint") throw new NotAMintError("Not a token mint on this network");
  const info = v.data.parsed.info;
  const program = v.owner === TOKEN_2022_PROGRAM_ID ? "TOKEN_2022" : "SPL_TOKEN";
  const extensions = (info.extensions ?? []).map((e) => e.extension);
  const use = Object.fromEntries((info.extensions ?? []).map((e) => [e.extension, extensionUse(e.extension, e.state, info.freezeAuthority)] as const).filter(([, u]) => u !== "active"));
  const limitations: string[] = [];

  // Metadata: Token-2022 metadata extension, else Metaplex PDA
  let metadata: TokenScan["metadata"] = null;
  const ext = info.extensions?.find((e) => e.extension === "tokenMetadata")?.state as { name?: string; symbol?: string; uri?: string; updateAuthority?: string | null } | undefined;
  if (ext) {
    metadata = { source: "token2022", name: ext.name, symbol: ext.symbol, uri: ext.uri, updateAuthority: ext.updateAuthority ?? undefined, isMutable: !!ext.updateAuthority };
  } else {
    const md = await rpc<{ value: { data: [string, string] } | null }>(network, "getAccountInfo", [metadataPda(mint).toBase58(), { encoding: "base64" }]).catch(() => null);
    if (!md) metadata = null;
    else if (md.value) {
      try { metadata = { source: "metaplex", ...decodeMetadata(decodeBase64(md.value.data[0])) }; } catch { metadata = { source: "none" }; }
    } else metadata = { source: "none" };
  }

  // Top holders (largest token accounts) + their owners
  let holders: TokenScan["holders"] = [];
  let top10Percent: number | null = null;
  try {
    const largest = await rpc<{ value: { address: string; amount: string }[] }>(network, "getTokenLargestAccounts", [mintStr, { commitment: "confirmed" }]);
    const supply = BigInt(info.supply);
    const owners = await rpc<{ value: ({ data: { parsed?: { info: { owner: string } } } } | null)[] }>(network, "getMultipleAccounts", [largest.value.map((l) => l.address), { encoding: "jsonParsed" }]);
    holders = largest.value.map((l, i) => {
      const owner = owners.value[i]?.data.parsed?.info.owner ?? null;
      let ownerIsProgram = false;
      try { ownerIsProgram = owner ? !PublicKey.isOnCurve(new PublicKey(owner).toBytes()) : false; } catch {}
      return { address: l.address, owner, amount: l.amount, percent: supply > 0n ? Number((BigInt(l.amount) * 1_000_000n) / supply) / 10_000 : 0, ownerIsProgram };
    });
    top10Percent = holders.slice(0, 10).reduce((a, h) => a + h.percent, 0);
  } catch {
    limitations.push("holders");
  }

  // Creation: oldest signature within the last 1000 (exact only if fewer than 1000 exist)
  let creation: TokenScan["creation"] = null;
  try {
    const sigs = await rpc<{ signature: string; blockTime: number | null }[]>(network, "getSignaturesForAddress", [mintStr, { limit: 1000 }]);
    const oldest = sigs[sigs.length - 1];
    if (oldest) creation = { signature: oldest.signature, blockTime: oldest.blockTime, exact: sigs.length < 1000 };
    if (sigs.length >= 1000) limitations.push("creation");
  } catch {
    limitations.push("creation");
  }

  // Market data (mainnet only)
  let market: MarketToken | null = null;
  let pairs: MarketPair[] = [];
  if (network === "mainnet") {
    market = await getToken(mintStr).catch(() => { limitations.push("market"); return null; });
    pairs = await getPairs(mintStr).then((r) => r.pairs).catch(() => { limitations.push("pairs"); return []; });
  } else limitations.push("devnetMarket");
  limitations.push("programOwned", "general");

  const base = { network, mint: mintStr, program, decimals: info.decimals, supply: info.supply, mintAuthority: info.mintAuthority, freezeAuthority: info.freezeAuthority, metadata, extensions, extensionUse: use, creation, holders, top10Percent, market, pairs } as const;
  const indicators = evaluateIndicators(base);
  return {
    ...base,
    indicators,
    summary: {
      warnings: indicators.filter((i) => i.level === "warning").length,
      cautions: indicators.filter((i) => i.level === "caution").length,
      unknowns: indicators.filter((i) => i.level === "unknown").length,
    },
    limitations,
    scannedAt: new Date().toISOString(),
  };
}
