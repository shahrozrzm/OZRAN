import { ok, route, Errors, decodeSegment, ipKey } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { tokenTrades } from "@/lib/server/token-trades";

/** Latest trades of a Mainnet token in its largest pool. Third-party data, shared by every visitor for 60 s. */
export const GET = route<{ params: Promise<{ mint: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`market-trades:${ipKey(req)}`, 60, 60_000);
  const mint = decodeSegment((await params).mint);
  if (!isValidSolanaAddress(mint)) throw Errors.badRequest("Not a Solana address");
  return ok(await upstream(() => tokenTrades(mint)));
});
