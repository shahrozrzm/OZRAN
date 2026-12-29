import type { Indicator, IndicatorLevel, TokenScan } from "@/lib/solana/scan-token";
import { OFFICIAL_LINKS } from "@/lib/site-content";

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
export function scanUrl(locale: string, mint: string, network: string): string {
  return `${new URL(OFFICIAL_LINKS.website).origin}/${locale}/app/scanner/token?address=${encodeURIComponent(mint)}&network=${network}`;
}

/** The length as X counts it: Chinese characters, emoji and direction isolates are 2. */
export const xLength = (s: string) => [...s].reduce((n, c) => n + (c <= "\u10ff" || (c >= "\u2010" && c <= "\u201f") ? 1 : 2), 0);
/** One post on X is 280, of which the link takes 23 and a space. */
const X_MAX = 280 - 24;

/** The least serious rows are left out until the text fits in one post on X; the picture still shows them. */
export function shareText(card: Pick<ScanCard, "title" | "rows" | "note">): string {
  const make = (n: number) => [card.title, "", ...card.rows.slice(0, n).map((r) => `• ${r.label}: ${r.value}`), "", card.note].join("\n");
  let n = card.rows.length;
  while (n > 2 && xLength(make(n)) > X_MAX) n--;
  return make(n);
}

export const telegramShare = (text: string, url: string) => `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
export const xShare = (text: string, url: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;

const COLOR: Record<IndicatorLevel, string> = { ok: "#4ade9f", info: "#aeb6ff", caution: "#ffd166", warning: "#ff8f6b", unknown: "#9aa0c3" };
export const CARD = { w: 1200, h: 675 };

/** Nothing from outside is drawn (no token picture): it could be anything, and it would lock the canvas against saving. */
export async function drawScanCard(canvas: HTMLCanvasElement, c: ScanCard): Promise<Blob | null> {
  const family = getComputedStyle(document.body).fontFamily;
  const font = (weight: number, px: number) => `${weight} ${px}px ${family}`;
  const words = c.title + c.note + c.rows.map((r) => r.label + r.value).join("");
  await Promise.all([400, 600, 700].map((w) => document.fonts.load(font(w, 30), words).catch(() => [])));
  const { w, h } = CARD;
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const glow = (x: number, y: number, r: number, color: string) => {
    const f = g.createRadialGradient(x, y, 0, x, y, r);
    f.addColorStop(0, color); f.addColorStop(1, "rgba(7,9,26,0)");
    g.fillStyle = f; g.fillRect(0, 0, w, h);
  };
  g.fillStyle = "#07091a"; g.fillRect(0, 0, w, h);
  glow(100, 0, 800, "#2a3480"); glow(w, h, 700, "#6a2880");

  const rtl = c.dir === "rtl", start = rtl ? w - 60 : 60, end = rtl ? 60 : w - 60;
  /** Text that is too long gets smaller, then is squeezed by the canvas: it never runs into its neighbour. */
  const text = (s: string, x: number, y: number, align: "start" | "end", weight: number, px: number, color: string, max: number, dir = c.dir) => {
    g.direction = dir; g.textAlign = (align === "start") !== rtl ? "left" : "right"; g.textBaseline = "alphabetic"; g.fillStyle = color;
    g.font = font(weight, px);
    const width = g.measureText(s).width;
    if (width > max) g.font = font(weight, Math.max(Math.floor(px * max / width), Math.ceil(px * 0.6)));
    g.fillText(s, x, y, max);
  };

  // The mark, as in components/brand/logo.tsx.
  const mx = rtl ? 60 : w - 60 - 218;
  g.save(); g.translate(mx, 46); g.lineJoin = "round"; g.strokeStyle = g.fillStyle = "#cfd6ff"; g.lineWidth = 3.2;
  g.stroke(new Path2D("M32 6 54.5 19v26L32 58 9.5 45V19z")); g.fill(new Path2D("M32 19 43 25.5v13L32 45 21 38.5v-13z")); g.restore();
  g.direction = "ltr"; g.textAlign = "left"; g.fillStyle = "#fff"; g.font = font(700, 34); g.fillText("OZRAN", mx + 78, 90, 140);

  text(c.title, start, 92, "start", 700, 42, "#ffffff", 780);
  text(c.mint, start, 138, "start", 400, 21, "#9aa0c3", 780, "ltr");

  const top = 176, height = 374, row = height / Math.max(c.rows.length, 4);
  g.fillStyle = "rgba(255,255,255,.045)"; g.strokeStyle = "rgba(255,255,255,.14)"; g.lineWidth = 1.5;
  g.beginPath(); g.roundRect(60, top, w - 120, height, 26); g.fill(); g.stroke();
  const s = rtl ? start - 36 : start + 36, e = rtl ? end + 36 : end - 36;
  c.rows.forEach((r, i) => {
    const y = top + row * i;
    if (i) { g.fillStyle = "rgba(255,255,255,.11)"; g.fillRect(96, y, w - 192, 1.5); }
    g.fillStyle = COLOR[r.level]; g.beginPath(); g.arc(rtl ? s - 8 : s + 8, y + row / 2, 8, 0, Math.PI * 2); g.fill();
    text(r.label, rtl ? s - 36 : s + 36, y + row / 2 + 10, "start", 400, 28, "#d5d8ee", 560);
    text(r.value, e, y + row / 2 + 10, "end", 700, 28, COLOR[r.level], 400);
  });

  text(c.note, start, 598, "start", 600, 23, "#ffffff", w - 120);
  text(c.date, start, 638, "start", 400, 20, "#9aa0c3", 700);
  text(new URL(OFFICIAL_LINKS.website).hostname, end, 638, "end", 700, 24, "#ffffff", 300, "ltr");
  return new Promise((done) => canvas.toBlob(done, "image/png"));
}
