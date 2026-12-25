import { publicEnv } from "@/lib/env";
import { FORMER_SITE_HOSTS } from "@/lib/site-address";

/**
 * Where a token's picture may be loaded from (S-6). Its address is chosen by whoever made the token: with a server of their
 * own they would see the IP address of everyone who opens a list with that token, and could change the picture later.
 * So only OZRAN itself and services on which the creator cannot see visitors; else the letters of the symbol are shown.
 * On 2026-12-25 all 259 pictures in the market lists came from the first four.
 * Not here on purpose: hosts that give each customer their own name (*.mypinata.cloud, *.vercel.app, buckets).
 */
const HOSTS = [
  "jup.ag", "coingecko.com", "dexscreener.com", "arweave.net", // the market data providers and permanent storage
  "irys.xyz", "ipfs.io", "dweb.link", "gateway.pinata.cloud", "nftstorage.link", "w3s.link", // public gateways
  "raw.githubusercontent.com",
];

export function tokenPicture(src: string | null | undefined): string | null {
  if (!src) return null;
  if (/^\/(?![/\\])/.test(src)) return src; // OZRAN's own upload
  let u: URL;
  try { u = new URL(src); } catch { return null; }
  if (u.protocol !== "https:" && u.origin !== new URL(publicEnv.appUrl).origin) return null;
  const known = u.host === new URL(publicEnv.appUrl).host || FORMER_SITE_HOSTS.includes(u.host) || HOSTS.some((h) => u.host === h || u.host.endsWith(`.${h}`));
  return known ? src : null;
}
