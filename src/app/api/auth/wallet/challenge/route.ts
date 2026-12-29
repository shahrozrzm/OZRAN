import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/server/db";
import { ok, parseJson, route, Errors, ipKey } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { buildSiwsMessage, isValidSolanaAddress, SIWS_STATEMENT } from "@/lib/auth/siws";
import { getSession } from "@/lib/server/session";
import { serverEnv } from "@/lib/env";
import { signInHost } from "@/lib/site-address";

const Body = z.object({
  address: z.string().refine(isValidSolanaAddress, "Invalid Solana address"),
  purpose: z.enum(["login", "link"]).default("login"),
  // Accepted for older clients; the sign-in message no longer names a network.
  network: z.enum(["devnet", "mainnet"]).optional(),
});

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export const POST = route(async (req) => {
  await enforceRateLimit(`challenge:${ipKey(req)}`, 20, 60_000);
  const { address, purpose } = await parseJson(req, Body);
  await enforceRateLimit(`challenge-addr:${ipKey(req)}:${address}`, 10, 60_000);

  // A wallet is linked to the account that asked for it, not to whichever is signed in when the signature arrives (BUG-110).
  const asker = purpose === "link" ? await getSession() : null;
  if (purpose === "link" && !asker) throw Errors.unauthorized();

  const domain = signInHost(new URL(req.url).host, serverEnv().appUrl);
  const nonce = randomBytes(16).toString("hex");
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + CHALLENGE_TTL_MS);
  const message = buildSiwsMessage({
    domain,
    address,
    nonce,
    issuedAt: issuedAt.toISOString(),
    expirationTime: expiresAt.toISOString(),
    statement: SIWS_STATEMENT,
  });
  if (!message) throw Errors.badRequest("Could not build challenge");

  await db.walletSignature.create({ data: { address, nonce, message, purpose: asker ? `link:${asker.user.id}` : purpose, expiresAt } });
  return ok({ nonce, message, expiresAt });
});
