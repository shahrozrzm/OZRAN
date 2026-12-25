import { z } from "zod";
import { Errors, ok, parseJson, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { withUserLock } from "@/lib/server/user-lock";
import { requireUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { audit } from "@/lib/server/audit";
import { inBackground } from "@/lib/server/background";
import { receiptsOf } from "@/lib/server/fee-receipts";
import { CATEGORIES, assertNoSecret, bodySchema, tellStaff } from "@/lib/support/tickets";

/** The signed-in user's own tickets. Restricted accounts can still reach support. */
export const GET = route(async (req) => {
  const { user } = await requireUser();
  const q = parseQuery(req, z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) }));
  const where = { userId: user.id };
  const [items, total] = await Promise.all([
    db.supportTicket.findMany({ where, orderBy: { lastMessageAt: "desc" }, take: 20, skip: (q.page - 1) * 20, select: { id: true, number: true, subject: true, category: true, status: true, lastMessageAt: true, createdAt: true } }),
    db.supportTicket.count({ where }),
  ]);
  return ok(serialize({ items, total, page: q.page, pageSize: 20 }));
});

/** Open a ticket with its first message, about one of the customer's own payments if they choose one. Staff get a message. */
export const POST = route(async (req) => {
  const { user } = await requireUser();
  await enforceRateLimit(`support-open:${user.id}`, 5, 3_600_000);
  const b = await parseJson(req, z.object({ subject: z.string().trim().min(3).max(120), category: z.enum(CATEGORIES), body: bodySchema, receiptId: z.string().min(1).max(64).optional() }));
  assertNoSecret(b.subject, b.body);
  const receipt = b.receiptId ? await db.feeReceipt.findFirst({ where: { id: b.receiptId, ...(await receiptsOf(user.id)) }, select: { id: true, network: true, number: true, mainnetNumber: true } }) : null;
  if (b.receiptId && !receipt) throw Errors.notFound("Receipt");
  const t = await withUserLock(user.id, async (tx) => {
    const open = await tx.supportTicket.count({ where: { userId: user.id, status: { in: ["open", "waiting_user"] } } });
    if (open >= 5) throw Errors.conflict("You already have 5 open tickets. Please continue in one of them.");
    return tx.supportTicket.create({
      data: { userId: user.id, receiptId: receipt?.id, subject: b.subject, category: b.category, priority: b.category === "security" ? "high" : "normal", messages: { create: { authorId: user.id, body: b.body } } },
      select: { id: true, number: true, category: true, priority: true },
    });
  });
  await audit({ action: "support.ticket.opened", category: "user", actorId: user.id, targetType: "SupportTicket", targetId: t.id, meta: { category: b.category, ...(receipt && { receiptId: receipt.id }) } });
  inBackground("support", tellStaff("new", t, receipt));
  return ok({ id: t.id, number: t.number });
});
