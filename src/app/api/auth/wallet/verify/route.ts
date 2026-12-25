import { z } from "zod";
import { db } from "@/lib/server/db";
import { withUserLock } from "@/lib/server/user-lock";
import { ok, parseJson, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { isValidSolanaAddress, verifySolanaSignature } from "@/lib/auth/siws";
import { bootstrapAdmin, createSession, getSession, recordFailedLogin } from "@/lib/server/session";
import { createUser } from "@/lib/server/users";
import { attachReferral } from "@/lib/server/referrals";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { APP_LINK_ID, offerAppLink } from "@/lib/server/app-link";

const Body = z.object({
  address: z.string().refine(isValidSolanaAddress, "Invalid Solana address"),
  nonce: z.string().regex(/^[a-f0-9]{32}$/),
  signature: z.string().min(64).max(100),
  /** Set when the sign-in was started by the home-screen app: that app may then collect it, once. */
  appLink: z.string().regex(APP_LINK_ID).optional(),
});

export const POST = route(async (req) => {
  await enforceRateLimit(`verify:${clientIp(req)}`, 20, 60_000);
  const { address, nonce, signature, appLink } = await parseJson(req, Body);

  const challenge = await db.walletSignature.findUnique({ where: { nonce } });
  if (!challenge || challenge.address !== address) {
    await recordFailedLogin("wallet", address, "unknown_nonce");
    throw Errors.badRequest("Unknown or mismatched challenge");
  }
  if (challenge.usedAt) {
    await recordFailedLogin("wallet", address, "nonce_reused");
    throw Errors.badRequest("Challenge already used");
  }
  if (challenge.expiresAt < new Date()) {
    await recordFailedLogin("wallet", address, "nonce_expired");
    throw Errors.badRequest("Challenge expired, request a new one");
  }

  // Burn the nonce before verifying so it can never be replayed, even on failure.
  const burned = await db.walletSignature.updateMany({ where: { id: challenge.id, usedAt: null }, data: { usedAt: new Date() } });
  if (burned.count !== 1) throw Errors.badRequest("Challenge already used");

  if (!verifySolanaSignature(challenge.message, signature, address)) {
    await recordFailedLogin("wallet", address, "bad_signature");
    await audit({ action: "auth.wallet_bad_signature", category: "security", severity: "warning", ip: clientIp(req), meta: { address } });
    throw Errors.badRequest("Signature verification failed");
  }

  const existingWallet = await db.wallet.findUnique({ where: { address }, include: { user: true } });

  // Linking an additional wallet to the signed-in account
  if (challenge.purpose === "link") {
    const ctx = await getSession();
    if (!ctx) throw Errors.unauthorized();
    if (existingWallet && existingWallet.userId !== ctx.user.id) throw Errors.conflict("This wallet is already linked to another account");
    if (!existingWallet) {
      await withUserLock(ctx.user.id, async (tx) => {
        const count = await tx.wallet.count({ where: { userId: ctx.user.id } });
        await tx.wallet.create({ data: { address, userId: ctx.user.id, verifiedAt: new Date(), isDefault: count === 0 } });
      });
      await audit({ action: "user.wallet_linked", category: "user", actorId: ctx.user.id, meta: { address } });
      await notify(ctx.user.id, "WALLET_CONNECTED", { title: "notifications.walletLinked.title", body: "notifications.walletLinked.body", data: { address } });
    }
    return ok({ linked: true });
  }

  let userId: string;
  if (existingWallet) {
    if (existingWallet.user.status === "SUSPENDED" || existingWallet.user.status === "DELETED") {
      await recordFailedLogin("wallet", address, "account_suspended");
      throw Errors.forbidden("This account is suspended");
    }
    userId = existingWallet.userId;
    await db.wallet.update({ where: { id: existingWallet.id }, data: { lastUsedAt: new Date() } });
  } else {
    const user = await createUser({});
    await db.wallet.create({ data: { address, userId: user.id, verifiedAt: new Date(), isDefault: true, lastUsedAt: new Date() } });
    userId = user.id;
    await audit({ action: "user.registered", category: "user", actorId: userId, meta: { method: "wallet" } });
    await attachReferral(userId);
  }

  await bootstrapAdmin(userId, { wallet: address });
  await createSession(userId, "wallet");
  if (appLink) await offerAppLink({ id: appLink, userId, address, ip: clientIp(req) });
  await audit({ action: "auth.login", category: "auth", actorId: userId, ip: clientIp(req), meta: { method: "wallet" } });
  await notify(userId, "WALLET_CONNECTED", { title: "notifications.walletConnected.title", body: "notifications.walletConnected.body", data: { address } });
  return ok({ userId, isNew: !existingWallet });
});
