/**
 * The home-screen app's half of a sign-in that finishes in Safari (src/lib/server/app-link.ts explains why and how).
 * The secret stays in this app's own storage; the link to Phantom carries only its hash.
 */
import { api } from "./api";

const KEY = "ozran.appLink";
const TTL_MS = 15 * 60 * 1000;

export function rememberAppLink(secret: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ secret, at: Date.now() })); } catch { /* storage switched off */ }
}
export const clearAppLink = () => { try { localStorage.removeItem(KEY); } catch { /* storage switched off */ } };
export function pendingAppLink(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as { secret: string; at: number } | null;
    return v && Date.now() - v.at < TTL_MS ? v.secret : null;
  } catch {
    return null;
  }
}
export const claimAppLink = (secret: string) => api<{ state: "waiting" | "ready" | "expired" | "network" }>("/api/auth/app-link", { method: "POST", json: { secret } });
