import { clientIp, Errors, ok, route } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { readMint } from "@/lib/server/mint-facts";

/** What Mainnet itself says about a token, next to the third-party figures of its page. Shared for five minutes. */
export const GET = route<{ params: Promise<{ mint: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`market:mint:${clientIp(req)}`, 60, 60_000);
  const { mint } = await params;
  if (!isValidSolanaAddress(mint)) throw Errors.badRequest("Invalid mint address");
  // Wrapped, so "not a token" is remembered too.
  const { facts, readAt } = await cached(`market:mint:${mint}`, 300_000, async () => ({ facts: await readMint(mint), readAt: new Date().toISOString() }));
  if (!facts) throw Errors.notFound("Token");
  return ok({ ...facts, readAt });
});
