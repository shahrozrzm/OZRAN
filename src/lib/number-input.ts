/**
 * What people type into an amount field, turned into plain digits with a dot. Persian and Arabic keyboards give their
 * own digits, and French, Russian and Spanish ones give a comma as the decimal sign: "0,5" must never become 05 = 5
 * (BUG-067).
 */
export function latinDigits(v: string): string {
  return v.replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0)).replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660));
}

/** A one-time or recovery code as typed: authenticator apps show "123 456", and a Persian or Arabic keyboard gives its own digits (BUG-113). */
export function codeText(raw: string): string {
  return latinDigits(raw).replace(/[\s\u200e\u200f\u2066-\u2069]/g, "");
}

/** Whole numbers written in groups of three ("1,000,000", "1,234.5"). A single comma is a decimal sign: too little is the safe reading. */
const GROUPED = [/^[1-9]\d{0,2}(,\d{3}){2,}$/, /^[1-9]\d{0,2}(\.\d{3}){2,}$/, /^[1-9]\d{0,2}(,\d{3})+\.\d+$/, /^[1-9]\d{0,2}(\.\d{3})+,\d+$/];

export function plainDecimal(raw: string): string {
  // \u066B is the Arabic decimal sign, \u066C its thousands sign.
  let v = latinDigits(raw).replace(/\u066B/g, ".").replace(/[\u066C_\s\u200e\u200f\u2066-\u2069]/g, "");
  if (GROUPED.some((r) => r.test(v))) {
    const last = /[.,](?!\d{3}(?:[.,]|$))/.exec(v)?.index ?? (/,/.test(v) && /\./.test(v) ? Math.max(v.lastIndexOf(","), v.lastIndexOf(".")) : -1);
    v = last < 0 ? v.replace(/[.,]/g, "") : `${v.slice(0, last).replace(/[.,]/g, "")}.${v.slice(last + 1)}`;
  }
  v = v.replace(/,/g, ".");
  const dot = v.indexOf(".");
  if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, "");
  return v.startsWith(".") ? `0${v}` : v;
}

/** A percentage as typed ("0.5"), in hundredths of a percent; null outside the limits or when it is not a number. */
export function percentToBps(raw: string, min: number, max: number): number | null {
  const v = plainDecimal(raw);
  if (!/^\d+\.?\d*$/.test(v)) return null;
  const bps = Math.round(Number(v) * 100);
  return bps >= min && bps <= max ? bps : null;
}

/**
 * What an order of `making` must bring at `price` (receive units for one sell unit), in base units, rounded to the nearest.
 * Whole numbers all the way: floats lose the last digits of large token amounts. Null when the price is not a number.
 */
export function orderTotal(making: bigint, price: string, sellDecimals: number, buyDecimals: number): bigint | null {
  const m = /^(\d+)(?:\.(\d*))?$/.exec(price);
  if (!m) return null;
  const frac = m[2] ?? "";
  const scale = 10n ** BigInt(sellDecimals + frac.length);
  return (2n * making * BigInt(m[1] + frac) * 10n ** BigInt(buyDecimals) + scale) / (2n * scale);
}

/** A number for an amount field or a sentence: never "1.2e-7", which reads as 1.2 once the letters are gone (BUG-074). */
export function plainNumber(v: number, significant = 6): string {
  return Number.isFinite(v) ? v.toLocaleString("en-US", { useGrouping: false, maximumSignificantDigits: significant }) : "";
}
