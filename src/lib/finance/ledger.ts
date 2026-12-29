/** Pure helpers for the financial dashboard. Amounts stay in their own currency: nothing is converted with a guessed price. */
export const EXPENSE_CATEGORIES = ["hosting", "rpc", "data", "security_audit", "legal", "marketing", "salaries", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const CURRENCIES = { USD: 2, SOL: 9 } as const;
export type Currency = keyof typeof CURRENCIES;
export const PERIODS = ["month", "30d", "quarter", "year", "all"] as const;
export type Period = (typeof PERIODS)[number];

/** "12.5" -> 1250n (USD cents) or 12_500_000_000n (lamports). Null for anything that is not a positive decimal with at most the currency's decimals. */
export function parseMoney(s: string, currency: Currency): bigint | null {
  const d = CURRENCIES[currency];
  const m = new RegExp(`^(\\d{1,12})(?:\\.(\\d{1,${d}}))?$`).exec(s.trim());
  if (!m) return null;
  const v = BigInt(m[1]) * 10n ** BigInt(d) + BigInt((m[2] ?? "").padEnd(d, "0") || "0");
  return v > 0n ? v : null;
}

export function formatMoney(v: bigint, currency: Currency): string {
  const d = CURRENCIES[currency];
  const neg = v < 0n, a = neg ? -v : v;
  const s = `${a / 10n ** BigInt(d)}.${(a % 10n ** BigInt(d)).toString().padStart(d, "0")}`.replace(/\.?0+$/, "");
  return `${neg ? "-" : ""}${s === "" ? "0" : s}`;
}

/** UTC range for a period ending at `now` (the "from" is inclusive). */
export function periodRange(p: Period, now: Date): { from: Date | null; to: Date } {
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  switch (p) {
    case "month": return { from: new Date(Date.UTC(y, m, 1)), to: now };
    case "30d": return { from: new Date(now.getTime() - 30 * 86_400_000), to: now };
    case "quarter": return { from: new Date(Date.UTC(y, m - (m % 3), 1)), to: now };
    case "year": return { from: new Date(Date.UTC(y, 0, 1)), to: now };
    default: return { from: null, to: now };
  }
}

/** Expenses carry a date, not a time (stored at 12:00 UTC): include the whole UTC day of `to`. */
export function endOfUtcDay(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - 1);
}

export interface ExpenseLike { currency: string; amount: bigint; category: string; voidedAt: Date | null }

/** Totals per currency and category (voided rows excluded) and the SOL net result: SOL fees minus SOL paid back and SOL expenses. */
export function summarize(revenueLamports: bigint, expenses: ExpenseLike[], refundedLamports = 0n) {
  const live = expenses.filter((e) => !e.voidedAt);
  const byCurrency = { USD: 0n, SOL: 0n } as Record<Currency, bigint>;
  const byCategory: Record<string, Record<Currency, bigint>> = {};
  for (const e of live) {
    const c = e.currency as Currency;
    if (!(c in byCurrency)) continue;
    byCurrency[c] += e.amount;
    (byCategory[e.category] ??= { USD: 0n, SOL: 0n })[c] += e.amount;
  }
  return { revenueLamports, expensesUsdCents: byCurrency.USD, expensesLamports: byCurrency.SOL, netLamports: revenueLamports - refundedLamports - byCurrency.SOL, byCategory, count: live.length };
}
