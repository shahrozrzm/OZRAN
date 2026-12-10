import { ok, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { scanToken, NotAMintError } from "@/lib/solana/scan-token";
import { cached } from "@/lib/market/cache";

export const GET = route<{ params: Promise<{ address: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`scan:${clientIp(req)}`, 20, 60_000);
  const address = zAddress.parse((await params).address);
  const network = zNetwork.parse(req.nextUrl.searchParams.get("network") ?? "mainnet");
  try {
    return ok(await cached(`scan:token:${network}:${address}`, 30_000, () => scanToken(address, network), { staleOnError: false }));
  } catch (e) {
    if (e instanceof NotAMintError) throw Errors.notFound("Token mint");
    throw e;
  }
});
