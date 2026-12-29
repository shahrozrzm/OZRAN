import { readFileSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import { locales } from "@/i18n/routing";
import { isOffensiveName } from "@/lib/market/moderation";
import { LISTED_MINTS, TOKEN_CHECKS, better, kindOf, type TokenCheck } from "@/lib/token-pages";

const messages = (l: string) => JSON.parse(readFileSync(`src/messages/${l}.json`, "utf8"));

describe("public token pages", () => {
  it("lists real addresses, each once", () => {
    expect(new Set(LISTED_MINTS).size).toBe(LISTED_MINTS.length);
    for (const m of LISTED_MINTS) { expect(new PublicKey(m).toBase58()).toBe(m); expect(kindOf(m)).toBeTruthy(); }
  });

  it("the file holds finished checks of listed tokens only", () => {
    expect(TOKEN_CHECKS.length).toBeGreaterThan(50);
    const file = JSON.parse(readFileSync("src/data/token-checks.json", "utf8")) as TokenCheck[];
    expect(file.map((c) => c.mint).filter((m) => !LISTED_MINTS.includes(m))).toEqual([]);
    for (const c of TOKEN_CHECKS) {
      expect(c.name && c.symbol, c.mint).toBeTruthy();
      expect(isOffensiveName(c.name, c.symbol), c.name).toBe(false);
      expect(Date.parse(c.checkedAt)).toBeLessThan(Date.now() + 86_400_000);
      // Both answers of the page rest on these two.
      for (const key of ["mintAuthority", "freezeAuthority"]) expect(["ok", "warning"]).toContain(c.indicators.find((i) => i.key === key)?.level);
    }
  });

  it.each(locales)("every fact has a text in %s", (l) => {
    const ind = messages(l).scanner.token.ind;
    for (const c of TOKEN_CHECKS) for (const i of c.indicators) if (i.level !== "unknown") expect(ind[i.key]?.[i.level], `${i.key}.${i.level}`).toBeTruthy();
  });

  it("the texts name no price and give no verdict as a fact", () => {
    const t = messages("en").site.tokenPages;
    expect(JSON.stringify(t)).not.toMatch(/is safe\b|is a scam|buy now|guarantee/i);
    expect(t.a.safe).toMatch(/No check can answer/);
  });

  it("a new scan replaces an old one only when nothing is missing from it", () => {
    const prev = TOKEN_CHECKS[0];
    const full: TokenCheck = { ...prev, indicators: prev.indicators.map((i) => ({ ...i, level: i.level === "unknown" ? "ok" : i.level })) };
    const partial: TokenCheck = { ...full, indicators: full.indicators.map((i, n) => (n === 3 ? { key: i.key, level: "unknown" } : i)) };
    expect(better(full, partial)).toBe(true);
    expect(better(partial, full)).toBe(false);
    expect(better(full, undefined)).toBe(true);
    expect(better({ ...full, name: "" }, undefined)).toBe(false);
  });

  it("are in the sitemap in every language with the day of the check", () => {
    const all = sitemap();
    const c = TOKEN_CHECKS[0];
    const own = all.filter((e) => e.url.endsWith(`/token/${c.mint}`));
    expect(own).toHaveLength(locales.length);
    expect(own.every((e) => (e.lastModified as Date).toISOString() === c.checkedAt)).toBe(true);
    expect(all.filter((e) => e.url.endsWith("/token"))).toHaveLength(locales.length);
  });
});
