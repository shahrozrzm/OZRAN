import { decodeSegment } from "@/lib/server/validators";
import { ok, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { getChart, supportedTimeframes } from "@/lib/market";
import { ALL_TIMEFRAMES, type Timeframe } from "@/lib/market/types";
import { isValidSolanaAddress } from "@/lib/auth/siws";

export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`chart:${clientIp(req)}`, 150, 60_000);
  const id = decodeSegment((await params).id);
  // Only a mint address or a CoinGecko id ever reaches a provider URL.
  if (!isValidSolanaAddress(id) && !/^cg:[a-z0-9-]{1,64}$/.test(id)) throw Errors.badRequest("Unknown asset id");
  const tf = req.nextUrl.searchParams.get("tf") as Timeframe;
  if (!ALL_TIMEFRAMES.includes(tf)) throw Errors.badRequest("Unknown timeframe");
  if (!supportedTimeframes(id).includes(tf)) throw Errors.badRequest("Timeframe not supported by the configured provider");
  return ok(await upstream(() => getChart(id, tf)));
});
