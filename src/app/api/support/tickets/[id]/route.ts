import { z } from "zod";
import { Errors, ok, parseJson, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { hasStaffAccess } from "@/lib/server/second-factor";
import { needsFreshSignIn, type Permission } from "@/lib/auth/permissions";
import { inBackground } from "@/lib/server/background";
import { PAYMENT } from "@/lib/server/fee-receipts";
import { PRIORITIES, STAFF_VIEW, STATUSES, assertNoSecret, replySchema, canActOnTickets, tellStaff } from "@/lib/support/tickets";

type Ctx = { params: Promise<{ id: string }> };

/** Owner or staff. Ids that are not yours read as not found. */
async function load(req: { id: string }, staffPerm: Permission) {
  const ctx = await requireUser();
  const t = await db.supportTicket.findUnique({ where: { id: req.id } });
  const staff = !!t && t.userId !== ctx.user.id && (await hasStaffAccess(ctx, staffPerm));
  if (!t || (t.userId !== ctx.user.id && !staff)) throw Errors.notFound("Ticket");
  return { ...ctx, t, staff };
}

export const GET = route<Ctx>(async (_req, { params }) => {
  const { t, staff } = await load({ id: (await params).id }, STAFF_VIEW);
  const messages = await db.supportMessage.findMany({ where: { ticketId: t.id, ...(staff ? {} : { internal: false }) }, orderBy: { createdAt: "asc" }, take: 500, select: { id: true, body: true, fromStaff: true, internal: true, createdAt: true } });
  const owner = staff ? await db.user.findUnique({ where: { id: t.userId }, select: { id: true, username: true, status: true, wallets: { select: { address: true }, take: 3 } } }) : null;
  const receipt = t.receiptId ? await db.feeReceipt.findUnique({ where: { id: t.receiptId }, select: PAYMENT }) : null;
  return ok(serialize({ ticket: t, messages, owner, receipt, staff }));
});

/** Staff actions need the permission and, like every admin change, a recent sign-in: replies speak for OZRAN. */
function assertStaffCanAct(permissions: readonly string[], signedInAt: Date) {
  if (!canActOnTickets(permissions)) throw Errors.forbidden();
  if (needsFreshSignIn("admin.support.manage", signedInAt)) throw Errors.signInAgain();
}

/** Reply. Staff replies need admin.support.manage or admin.users.manage; `internal` notes are staff-only. */
export const POST = route<Ctx>(async (req, { params }) => {
  const { user, t, permissions, session } = await load({ id: (await params).id }, STAFF_VIEW);
  const isOwner = t.userId === user.id;
  const asStaff = !isOwner;
  if (asStaff) assertStaffCanAct(permissions, session.createdAt);
  await enforceRateLimit(`support-msg:${user.id}`, 30, 3_600_000);
  const b = await parseJson(req, z.object({ body: replySchema, internal: z.boolean().default(false) }));
  if (b.internal && !asStaff) throw Errors.forbidden();
  assertNoSecret(b.body);
  if (t.status === "closed" && isOwner) throw Errors.conflict("This ticket is closed. Please open a new one.");
  const now = new Date();
  await db.$transaction([
    db.supportMessage.create({ data: { ticketId: t.id, authorId: user.id, fromStaff: asStaff, internal: b.internal, body: b.body } }),
    db.supportTicket.update({ where: { id: t.id }, data: b.internal ? {} : { lastMessageAt: now, status: asStaff ? "waiting_user" : "open" } }),
  ]);
  if (asStaff) {
    await audit({ action: b.internal ? "support.note.added" : "support.reply.sent", category: "admin", actorId: user.id, targetType: "SupportTicket", targetId: t.id });
    if (!b.internal) await notify(t.userId, "ACCOUNT_UPDATE", { title: "notifications.supportReply.title", body: "notifications.supportReply.body", data: { number: t.number, subject: t.subject }, href: `/app/support?ticket=${t.id}` }, { always: true }).catch(() => null);
  } else if (t.status !== "open") inBackground("support", tellStaff("reply", t)); // an open ticket was already announced
  return ok({ sent: true });
});

/** Status and priority. Owners may only close (or reopen a resolved ticket); staff may set anything. */
export const PATCH = route<Ctx>(async (req, { params }) => {
  const { user, t, permissions, session } = await load({ id: (await params).id }, STAFF_VIEW);
  const b = await parseJson(req, z.object({ status: z.enum(STATUSES).optional(), priority: z.enum(PRIORITIES).optional() }));
  const isOwner = t.userId === user.id;
  if (!isOwner) assertStaffCanAct(permissions, session.createdAt);
  if (isOwner && !canActOnTickets(permissions)) {
    if (b.priority || !b.status || !(b.status === "closed" || (b.status === "open" && t.status === "resolved"))) throw Errors.forbidden("You can close the ticket, or reopen a resolved one.");
  }
  const row = await db.supportTicket.update({ where: { id: t.id }, data: { ...(b.status ? { status: b.status } : {}), ...(b.priority ? { priority: b.priority } : {}) } });
  await audit({ action: "support.ticket.updated", category: isOwner ? "user" : "admin", actorId: user.id, targetType: "SupportTicket", targetId: t.id, meta: { from: t.status, to: row.status, priority: row.priority } });
  if (isOwner && row.status === "open" && t.status !== "open") inBackground("support", tellStaff("reopened", row));
  return ok({ ticket: serialize(row) });
});
