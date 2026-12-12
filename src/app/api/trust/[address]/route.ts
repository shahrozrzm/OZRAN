import { ok, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { NotAMintError } from "@/lib/solana/scan-token";
import { analyzeToken } from "@/lib/trust/analyze";
import { cached } from "@/lib/market/cache";
import { loadOzranFacts } from "@/lib/server/trust-ozran";

/** Fresh enough for a risk report, and one analysis (about 8 RPC calls) serves everyone asking in that window. */
const TRUST_TTL_MS = 120_000;

export const GET = route<{ params: Promise<{ address: string }> }>(async (req, { params }) => {
  const address = zAddress.parse((await params).address);
  const network = zNetwork.parse(req.nextUrl.searchParams.get("network") ?? "mainnet");
  // Per client (shared across instances), then a per-instance ceiling on fresh analyses so many clients together
  // cannot exhaust the RPC: cache hits do not count against the ceiling.
  await enforceRateLimit(`trust:${clientIp(req)}`, 10, 60_000);
  try {
    return ok(await cached(`trust:${network}:${address}`, TRUST_TTL_MS, async () => {
      await enforceRateLimit("rpc:trust-analyses", 60, 60_000);
      return analyzeToken(address, network, undefined, { ozran: loadOzranFacts });
    }, { staleOnError: false, shared: true }));
  } catch (e) {
    if (e instanceof NotAMintError) throw Errors.notFound("Token mint");
    throw e;
  }
});
