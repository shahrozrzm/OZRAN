import "server-only";
import { isServiceOpen } from "@/lib/mainnet-services";
import { getPairs } from "@/lib/market";
import { ProviderError } from "@/lib/market/http";
import { jupQuote } from "@/lib/trade/jupiter";
import { NATIVE_MINT } from "@/lib/solana/constants";
import { readMint } from "./mint-facts";
import { readPumpCurve } from "./pump";
import { OZRN_MINT, OZRN_SYMBOL, PRE_LAUNCH_CHECKS, tradingOpen, type OzrnChecks, type OzrnOnChain, type OzrnState } from "@/lib/ozrn";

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
  const config = { mint, mainnet: isServiceOpen("swaps"), authorized };
  const checkedAt = new Date().toISOString();
  if (!mint) {
    const checks = evaluateOzrn({ ...config, onChain: null, poolLiquidityUsd: null, route: false });
    return { mint: null, checks, tradingOpen: tradingOpen(checks), onChain: null, checkedAt };
  }
  const [onChain, pairs, route, pump] = await Promise.all([orUndefined(readMint(mint)), orUndefined(getPairs(mint)), orUndefined(hasRoute(mint)), orUndefined(readPumpCurve(mint))]);
  const checks = evaluateOzrn({ ...config, onChain, poolLiquidityUsd: pairs ? Math.max(0, ...pairs.pairs.map((x) => x.liquidityUsd ?? 0)) : undefined, route });
  return { mint, pump, checks, tradingOpen: tradingOpen(checks), onChain: onChain ?? null, checkedAt };
}
