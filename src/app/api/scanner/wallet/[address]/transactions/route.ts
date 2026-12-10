import { ok, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork, zSignature } from "@/lib/server/validators";
import { scanWalletTransactions } from "@/lib/solana/scan-wallet";
import { cached } from "@/lib/market/cache";

export const GET = route<{ params: Promise<{ address: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`scan-tx:${clientIp(req)}`, 20, 60_000);
  const address = zAddress.parse((await params).address);
  const network = zNetwork.parse(req.nextUrl.searchParams.get("network") ?? "mainnet");
  const b = req.nextUrl.searchParams.get("before");
  const before = b ? zSignature.parse(b) : undefined;
  return ok(await cached(`scan:wtx:${network}:${address}:${before ?? ""}`, 20_000, () => scanWalletTransactions(address, network, { before, limit: 20 }), { staleOnError: false }));
});
