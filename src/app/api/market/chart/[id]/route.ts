import { ok, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { getChart, supportedTimeframes } from "@/lib/market";
import { ALL_TIMEFRAMES, type Timeframe } from "@/lib/market/types";

export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  enforceRateLimit(`chart:${clientIp(req)}`, 60, 60_000);
  const id = decodeURIComponent((await params).id);
  const tf = req.nextUrl.searchParams.get("tf") as Timeframe;
  if (!ALL_TIMEFRAMES.includes(tf)) throw Errors.badRequest("Unknown timeframe");
  if (!supportedTimeframes(id).includes(tf)) throw Errors.badRequest("Timeframe not supported by the configured provider");
  return ok(await upstream(() => getChart(id, tf)));
});
