import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/server/db";
import { ok, parseJson, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { buildSiwsMessage, isValidSolanaAddress, SIWS_STATEMENT } from "@/lib/auth/siws";
import { serverEnv } from "@/lib/env";

const Body = z.object({
  address: z.string().refine(isValidSolanaAddress, "Invalid Solana address"),
  purpose: z.enum(["login", "link"]).default("login"),
  network: z.enum(["devnet", "mainnet"]).default("devnet"),
});

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export const POST = route(async (req) => {
  enforceRateLimit(`challenge:${clientIp(req)}`, 20, 60_000);
  const { address, purpose, network } = await parseJson(req, Body);
  enforceRateLimit(`challenge-addr:${address}`, 10, 60_000);

  const domain = new URL(serverEnv().appUrl).host;
  const nonce = randomBytes(16).toString("hex");
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + CHALLENGE_TTL_MS);
  const message = buildSiwsMessage({
    domain,
    address,
    nonce,
    issuedAt: issuedAt.toISOString(),
    expirationTime: expiresAt.toISOString(),
    chainId: `solana:${network}`,
    statement: SIWS_STATEMENT,
  });
  if (!message) throw Errors.badRequest("Could not build challenge");

  await db.walletSignature.create({ data: { address, nonce, message, purpose, expiresAt } });
  return ok({ nonce, message, expiresAt });
});
