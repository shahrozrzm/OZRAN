import { ok, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { scanWalletHoldings, walletFirstActivity } from "@/lib/solana/scan-wallet";
import { cached } from "@/lib/market/cache";

export const GET = route<{ params: Promise<{ address: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`scan:${clientIp(req)}`, 30, 60_000);
  const address = zAddress.parse((await params).address);
  const network = zNetwork.parse(req.nextUrl.searchParams.get("network") ?? "mainnet");
  const [holdings, activity] = await Promise.all([
    cached(`scan:wallet:${network}:${address}`, 20_000, () => scanWalletHoldings(address, network), { staleOnError: false }),
    cached(`scan:wallet-first:${network}:${address}`, 300_000, () => walletFirstActivity(address, network)).catch(() => null),
  ]);
  return ok({ ...holdings, activity });
});
