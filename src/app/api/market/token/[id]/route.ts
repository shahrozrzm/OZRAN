import { decodeSegment } from "@/lib/server/validators";
import { ok, route, Errors, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { getPairs, getToken, supportedTimeframes } from "@/lib/market";

export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`market:${clientIp(req)}`, 300, 60_000);
  const { id } = await params;
  const token = await upstream(() => getToken(decodeSegment(id)));
  if (!token) throw Errors.notFound("Token");
  const pairs = token.chain === "solana" ? await getPairs(token.id).catch(() => null) : null;
  return ok({ token, pairs: pairs?.pairs ?? [], links: pairs?.info ?? null, pairsAvailable: pairs !== null, timeframes: supportedTimeframes(token.id) });
});
