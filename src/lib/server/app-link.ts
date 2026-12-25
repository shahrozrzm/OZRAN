import "server-only";
import { createHash } from "node:crypto";
import { db } from "./db";

/**
 * Hands a finished wallet sign-in from Safari to the OZRAN app on the same iPhone's home screen (BUG-039).
 *
 * iOS keeps the storage of the two apart and Phantom always returns to Safari, so the app cannot receive the answer. The
 * app makes a secret and keeps it; only the secret's hash (`id`) travels through Phantom and Safari. When the wallet's
 * signature has been verified in Safari, `offerAppLink` records the hash. The app then presents the secret, once.
 *
 * What stops someone from sending another person such a link and collecting their session: the secret alone is not
 * enough. Both halves must come from the same network address, within five minutes, and Safari says before the signature
 * that it signs in the app on this phone. An administrator still needs the second factor, which belongs to one session.
 *
 * The record is a WalletSignature row (purpose "app"). Its nonce has a prefix that the sign-in route does not accept, so
 * neither can be used as the other.
 */
const TTL_MS = 5 * 60 * 1000;
export const APP_LINK_ID = /^[a-f0-9]{64}$/;
export const appLinkId = (secret: string) => createHash("sha512").update(secret).digest("hex").slice(0, 64);

/** An IPv4 address, or the /64 of an IPv6 one: a phone changes the rest of it by itself. */
export function networkOf(ip: string) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const all = ip.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":");
}

export async function offerAppLink(o: { id: string; userId: string; address: string; ip: string }) {
  await db.walletSignature.createMany({
    data: [{ nonce: `app:${o.id}`, purpose: "app", address: o.address, message: JSON.stringify({ userId: o.userId, network: networkOf(o.ip) }), expiresAt: new Date(Date.now() + TTL_MS) }],
    skipDuplicates: true,
  });
}

export type AppLinkClaim = { state: "waiting" | "expired" } | { state: "network" | "ready"; userId: string };

/** `waiting`: Safari has not finished. Anything else ends it: a record is used up by the first claim, whatever the answer. */
export async function claimAppLink(secret: string, ip: string): Promise<AppLinkClaim> {
  const row = await db.walletSignature.findUnique({ where: { nonce: `app:${appLinkId(secret)}` } });
  if (!row) return { state: "waiting" };
  if (row.usedAt || row.expiresAt < new Date()) return { state: "expired" };
  const burned = await db.walletSignature.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (burned.count !== 1) return { state: "expired" };
  const { userId, network } = JSON.parse(row.message) as { userId: string; network: string };
  return { state: network === networkOf(ip) ? "ready" : "network", userId };
}
