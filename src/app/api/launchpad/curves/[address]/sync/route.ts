import { z } from "zod";
import { ok, parseJson, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork, zSignature } from "@/lib/server/validators";
import { ingestSignature, refreshCurve } from "@/lib/server/curves";

/**
 * Public: after a confirmed trade, the page sends its signature so the index updates at once (the cron catches up
 * anyway). The server reads the transaction from the chain itself; only events of our program count.
 */
export const POST = route<{ params: Promise<{ address: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`curve-sync:${clientIp(req)}`, 30, 60_000);
  const address = zAddress.parse((await params).address);
  const b = await parseJson(req, z.object({ network: zNetwork, signature: zSignature.optional() }));
  const events = b.signature ? await ingestSignature(b.network, b.signature) : [];
  const row = await refreshCurve(b.network, address);
  if (!row) throw Errors.notFound("Curve");
  return ok({ events: events.filter((e) => "curve" in e && e.curve === address).length, phase: row.phase });
});
