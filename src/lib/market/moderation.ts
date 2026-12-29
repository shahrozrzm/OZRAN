import type { MarketToken } from "./types";

/**
 * Public token lists (trending, new, top) come straight from third-party feeds, where anyone can name a token
 * anything. Names built on hate slurs are left out of those curated lists so they never headline OZRAN's pages.
 * Search, direct links and scanners still show every token: this only affects what OZRAN chooses to feature.
 */
const STEMS = ["nigger", "nigga", "niggr", "faggot", "kike", "chink", "tranny", "retard", "wetback", "gook", "raghead", "sandnigger", "heilhitler", "siegheil"];
const WORDS = new Set(["fag", "fags", "spic", "spics", "coon", "coons", "kikes", "nazi", "kkk", "hitler", "1488"]);
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };

const squash = (s: string) => s.toLowerCase().replace(/[013457@$!]/g, (c) => LEET[c] ?? c);

export function isOffensiveName(...parts: (string | null | undefined)[]) {
  for (const raw of parts) {
    if (!raw) continue;
    const s = squash(raw);
    const joined = s.replace(/[^a-z]/g, "").replace(/(.)\1{2,}/g, "$1$1");
    if (STEMS.some((w) => joined.includes(w))) return true;
    if (raw.toLowerCase().split(/[^a-z0-9]+/).some((w) => WORDS.has(w) || WORDS.has(squash(w)))) return true;
  }
  return false;
}

export const featureable = (items: MarketToken[]) => items.filter((t) => !isOffensiveName(t.symbol, t.name));
