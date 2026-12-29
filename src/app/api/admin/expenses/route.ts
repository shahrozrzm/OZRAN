import { z } from "zod";
import { Errors, ok, parseJson, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { csvResponse } from "@/lib/server/csv";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { EXPENSE_CATEGORIES, PERIODS, formatMoney, parseMoney, periodRange, endOfUtcDay, type Currency } from "@/lib/finance/ledger";

/** Expense ledger: list (with voided rows, marked) and CSV. Needs admin.reports.view. */
export const GET = route(async (req) => {
  const { user } = await requirePermission("admin.reports.view");
  const q = parseQuery(req, z.object({ period: z.enum(PERIODS).default("all"), page: z.coerce.number().int().min(1).max(5000).default(1), format: z.enum(["json", "csv"]).default("json") }));
  const { from, to } = periodRange(q.period, new Date());
  const where = { incurredAt: { ...(from ? { gte: from } : {}), lte: endOfUtcDay(to) } };
  if (q.format === "csv") {
    const rows = await db.expense.findMany({ where, orderBy: { incurredAt: "asc" }, take: 100_000 });
    await audit({ action: "admin.expenses.exported", category: "admin", actorId: user.id, meta: { rows: rows.length, period: q.period } });
    return csvResponse(`ozran-expenses-${q.period}.csv`, ["incurred_at_utc", "category", "description", "currency", "amount", "reference", "voided_at_utc", "void_reason", "id"],
      rows.map((r) => [r.incurredAt, r.category, r.description, r.currency, formatMoney(r.amount, r.currency as Currency), r.reference, r.voidedAt, r.voidReason, r.id]));
  }
  const [items, total] = await Promise.all([
    db.expense.findMany({ where, orderBy: { incurredAt: "desc" }, take: 25, skip: (q.page - 1) * 25 }),
    db.expense.count({ where }),
  ]);
  return ok(serialize({ items, total, page: q.page, pageSize: 25 }));
});

/** Record an expense. Needs admin.fees.manage. Audit-logged; rows are never deleted (void instead). */
export const POST = route(async (req) => {
  const { user } = await requirePermission("admin.fees.manage");
  await enforceRateLimit(`admin-expense:${user.id}`, 60, 3_600_000);
  const b = await parseJson(req, z.object({
    incurredAt: z.coerce.date().refine((d) => d.getTime() <= Date.now() + 86_400_000, "In the future"),
    category: z.enum(EXPENSE_CATEGORIES),
    description: z.string().trim().min(3).max(200),
    currency: z.enum(["USD", "SOL"]),
    amount: z.string().trim().max(24),
    reference: z.string().trim().max(200).optional(),
  }));
  const amount = parseMoney(b.amount, b.currency);
  if (amount == null) throw Errors.badRequest(`Invalid amount (positive number, at most ${b.currency === "USD" ? 2 : 9} decimals)`);
  const row = await db.expense.create({ data: { incurredAt: b.incurredAt, category: b.category, description: b.description, currency: b.currency, amount, reference: b.reference || null, createdById: user.id } });
  await audit({ action: "admin.expense.created", category: "admin", severity: "warning", actorId: user.id, targetType: "Expense", targetId: row.id, meta: { category: b.category, currency: b.currency, amount: formatMoney(amount, b.currency) } });
  return ok({ item: serialize(row) });
});
