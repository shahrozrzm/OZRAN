import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function shortAddress(a: string, head = 4, tail = 4) {
  if (!a) return "";
  return a.length <= head + tail + 1 ? a : `${a.slice(0, head)}…${a.slice(-tail)}`;
}

/** Compact money / number formatting. Returns "—" for missing values instead of inventing numbers. */
export function formatMoney(v: number | null | undefined, currency: string, locale = "en", opts: { compact?: boolean } = {}) {
  if (v == null || !Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (opts.compact && abs >= 10_000) {
    return new Intl.NumberFormat(locale, { style: "currency", currency, notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(v);
  }
  const digits = abs === 0 ? 2 : abs < 0.0001 ? 10 : abs < 0.01 ? 6 : abs < 1 ? 4 : 2;
  return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: digits, minimumFractionDigits: Math.min(2, digits) }).format(v);
}

export const formatUsd = (v: number | null | undefined, locale = "en", opts: { compact?: boolean } = {}) => formatMoney(v, "USD", locale, opts);

export function formatNumber(v: number | null | undefined, locale = "en", opts: { compact?: boolean; maxFrac?: number } = {}) {
  if (v == null || !Number.isFinite(v)) return "—";
  return new Intl.NumberFormat(locale, {
    notation: opts.compact && Math.abs(v) >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: opts.maxFrac ?? (Math.abs(v) < 1 ? 6 : 2),
  }).format(v);
}

export function formatPct(v: number | null | undefined, locale = "en") {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v > 0 ? "+" : ""}${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(v)}%`;
}

/** Converts a base-unit integer string to a decimal string without floating point loss. */
export function fromBaseUnits(amount: string | bigint, decimals: number) {
  const s = BigInt(amount).toString();
  const neg = s.startsWith("-");
  const digits = neg ? s.slice(1) : s;
  if (decimals === 0) return s;
  const padded = digits.padStart(decimals + 1, "0");
  const int = padded.slice(0, -decimals);
  const frac = padded.slice(-decimals).replace(/0+$/, "");
  return `${neg ? "-" : ""}${int}${frac ? "." + frac : ""}`;
}

/** Converts a human decimal string to base units. Throws on invalid input or too many decimals. */
export function toBaseUnits(amount: string, decimals: number): bigint {
  const s = amount.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error("Invalid amount");
  const [int, frac = ""] = s.split(".");
  if (frac.length > decimals) throw new Error(`Too many decimal places (max ${decimals})`);
  return BigInt(int + frac.padEnd(decimals, "0"));
}

export function timeAgo(date: Date | string | number, locale = "en") {
  const d = typeof date === "object" ? date : new Date(date);
  const diff = (d.getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]];
  for (const [unit, sec] of units) if (Math.abs(diff) >= sec || unit === "second") return rtf.format(Math.round(diff / sec), unit);
  return "";
}

/** An http(s) URL from untrusted data (chain metadata, provider feeds), or null. Never javascript:, data: and the like. */
export function safeHref(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(u.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Copies a text. false = the browser refused (no permission, an embedded page): never say "copied" then (BUG-059). */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
