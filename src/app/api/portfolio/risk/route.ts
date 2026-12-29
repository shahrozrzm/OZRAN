import { z } from "zod";
import { ok, parseJson, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { analyzeToken } from "@/lib/trust/analyze";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { SCORE_BATCH, type TokenScore } from "@/lib/intel/portfolio-risk";

/**
 * Trust Scores for a few tokens of the portfolio (shared 2-minute cache). One score needs up to about 15 outside calls
 * and a request may make 50 (BUG-056), so the page asks for `SCORE_BATCH` tokens at a time and adds the results up.
 * `failed` names the tokens that could not be read just now, which is not the same as "no score".
 */
export const POST = route(async (req) => {
  const { user } = await requireUser();
  await enforceRateLimit(`portfolio-risk:${user.id}`, 24, 60_000);
  const b = await parseJson(req, z.object({ network: zNetwork, mints: z.array(zAddress).min(1).max(SCORE_BATCH) }));
  const scores: TokenScore[] = [];
  const failed: string[] = [];
  await Promise.all([...new Set(b.mints)].map(async (mint) => {
    try {
      const r = await cached(`trust:${b.network}:${mint}`, 120_000, async () => {
        await enforceRateLimit("rpc:trust-analyses", 60, 60_000);
        return analyzeToken(mint, b.network);
      }, { staleOnError: false, shared: true });
      scores.push({ mint, score: r.score, riskClass: r.riskClass, complete: r.complete });
    } catch { failed.push(mint); }
  }));
  return ok({ network: b.network, scores, failed });
});
