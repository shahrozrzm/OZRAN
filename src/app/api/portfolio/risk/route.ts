import { z } from "zod";
import { ok, parseJson, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { analyzeToken } from "@/lib/trust/analyze";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { NATIVE_MINT, USDC_MINT_MAINNET, USDC_MINT_DEVNET, USDT_MINT_MAINNET } from "@/lib/solana/constants";
import { portfolioRisk, type RiskPosition } from "@/lib/intel/portfolio-risk";

const REFERENCE = new Set([NATIVE_MINT, USDC_MINT_MAINNET, USDC_MINT_DEVNET, USDT_MINT_MAINNET]);
const MAX = 12;

/**
 * Portfolio risk for the positions the portfolio page already shows (values come from /api/portfolio). Each token is
 * scored with the Trust Score engine (shared 2-minute cache); at most 12 tokens, largest first.
 */
export const POST = route(async (req) => {
  const { user } = await requireUser();
  await enforceRateLimit(`portfolio-risk:${user.id}`, 6, 60_000);
  const b = await parseJson(req, z.object({
    network: zNetwork,
    positions: z.array(z.object({ mint: zAddress, symbol: z.string().max(24).nullable(), valueUsd: z.number().min(0).max(1e13).nullable() })).max(200),
  }));
  const sorted = [...b.positions].sort((a, c) => (c.valueUsd ?? -1) - (a.valueUsd ?? -1));
  const toScore = sorted.filter((p) => !REFERENCE.has(p.mint) && p.valueUsd != null).slice(0, MAX).map((p) => p.mint);
  const scores = new Map(await Promise.all(toScore.map(async (mint) => {
    try {
      const r = await cached(`trust:${b.network}:${mint}`, 120_000, async () => {
        await enforceRateLimit("rpc:trust-analyses", 60, 60_000);
        return analyzeToken(mint, b.network);
      }, { staleOnError: false, shared: true });
      return [mint, { score: r.score, riskClass: r.riskClass, complete: r.complete }] as const;
    } catch { return [mint, null] as const; }
  })));
  const positions: RiskPosition[] = sorted.map((p) => {
    const s = scores.get(p.mint);
    return { mint: p.mint, symbol: p.symbol, valueUsd: p.valueUsd, reference: REFERENCE.has(p.mint), score: s?.score ?? null, riskClass: s?.riskClass ?? null, complete: s?.complete ?? false };
  });
  return ok({ network: b.network, positions, summary: portfolioRisk(positions), scoredLimit: MAX });
});
