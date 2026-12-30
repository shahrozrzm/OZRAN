import type { Indicator, IndicatorLevel, TokenScan } from "@/lib/solana/scan-token";
import { OFFICIAL_LINKS } from "@/lib/site-content";
import { formatNumber } from "@/lib/utils";

/**
 * What a visitor passes on from a token scan: a short text, a link to the same scan and a picture drawn in the browser.
 * It states facts only, never "safe" or "unsafe", and names the token by its address too: anyone can copy a symbol.
 */
export interface ShareRow { key: string; level: IndicatorLevel; label: string; value: string }
export interface ScanCard { title: string; token: string; mint: string; rows: ShareRow[]; note: string; date: string; dir: "ltr" | "rtl" }

const ORDER: Record<IndicatorLevel, number> = { warning: 0, caution: 1, ok: 2, info: 3, unknown: 4 };
const FIRST = ["mintAuthority", "freezeAuthority"];

/** Minting and freezing always; then the most serious of the others. What could not be read is not passed on. */
export function shareIndicators(all: Indicator[], max = 5): Indicator[] {
  const first = FIRST.flatMap((k) => all.filter((i) => i.key === k));
  const rest = all.filter((i) => !FIRST.includes(i.key) && ORDER[i.level] <= 2).sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  return [...first, ...rest].slice(0, max);
}

/** The symbol is written by a stranger: no dots, slashes, spaces or direction marks, so it can carry neither a link nor a sentence. */
export function shareToken(scan: Pick<TokenScan, "mint" | "metadata" | "market">): string {
  const symbol = (scan.metadata?.symbol || scan.market?.symbol || "").replace(/[^\p{L}\p{N}$_-]/gu, "").slice(0, 12);
  const short = `${scan.mint.slice(0, 4)}…${scan.mint.slice(-4)}`;
  return symbol ? `${symbol} (${short})` : short;
}

/** Always the main address, also for a visitor on the former one. */
export function scanUrl(locale: string, address: string, network: string, page: "token" | "wallet" = "token"): string {
  return `${new URL(OFFICIAL_LINKS.website).origin}/${locale}/app/scanner/${page}?address=${encodeURIComponent(address)}&network=${network}`;
}

type Text = ((key: string, values?: Record<string, string>) => string) & { has(key: string): boolean };

/** Title, rows and note of a scan in the reader's language. The same words in the site's picture and in the Telegram bot. */
export function scanCard(data: TokenScan, locale: string, texts: { scanner: Text; creator: (key: string) => string; common: (key: string) => string }): ScanCard {
  const { scanner: t, creator: tk, common: tc } = texts;
  const rtl = locale === "fa" || locale === "ar";
  const token = shareToken(data);
  const value = (i: Indicator) => {
    if (i.key === "metadataMutable") return i.level === "ok" ? tk("immutable") : tk("mutable");
    if (i.key === "mintAuthority" || i.key === "freezeAuthority" || i.key.startsWith("ext_")) return i.level === "ok" ? tk("revoked") : t("shareActive");
    if (typeof i.value !== "number") return t(`levels.${i.level}`);
    if (i.key === "liquidity") return rtl ? `\u2066$${formatNumber(i.value, "en", { compact: true })}\u2069` : `$${formatNumber(i.value, locale, { compact: true })}`;
    return i.key === "concentration" || i.key === "singleHolder" ? `${formatNumber(i.value, locale)}%` : t(`levels.${i.level}`);
  };
  return {
    title: t("shareLead", { token }), token, mint: data.mint, note: t("shareNote"),
    // Isolated: without that, "Mainnet" and the day change places in Arabic.
    date: [data.network === "mainnet" ? tc("mainnet") : tc("devnet"), new Date(data.scannedAt).toLocaleDateString(locale, { dateStyle: "long" })].map((x) => `\u2068${x}\u2069`).join(" · "),
    dir: rtl ? "rtl" : "ltr",
    rows: shareIndicators(data.indicators).map((i) => ({ key: i.key, level: i.level, label: t.has(`ind.${i.key}.title`) ? t(`ind.${i.key}.title`) : i.key, value: value(i) })),
  };
}
