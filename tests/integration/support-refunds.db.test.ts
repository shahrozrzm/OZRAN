/**
 * Support and refunds (CR-12), against the real Postgres schema: staff hear of a ticket without learning what it says, a
 * ticket can name one of the customer's own payments, and a refund is recorded only as the network shows it.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ id: "", permissions: [] as string[] }));
const staff = vi.hoisted(() => ({ sent: [] as string[], fail: false }));
const chain = vi.hoisted(() => ({ tx: null as unknown }));
vi.mock("@/lib/server/session", async () => {
  const { Errors } = await import("@/lib/server/api-errors");
  const ctx = () => ({ user: { id: who.id }, permissions: who.permissions, session: { id: "s", createdAt: new Date() } });
  return { requireUser: vi.fn(async () => ctx()), requirePermission: vi.fn(async (p: string) => { if (!who.permissions.includes(p)) throw Errors.forbidden(); return ctx(); }) };
});
vi.mock("@/lib/server/second-factor", () => ({ hasStaffAccess: vi.fn(async (c: { permissions: string[] }, p: string) => c.permissions.includes(p)) }));
const background = vi.hoisted(() => ({ work: [] as Promise<unknown>[] }));
vi.mock("@/lib/server/background", async (original) => {
  const { inBackground } = await original<typeof import("@/lib/server/background")>();
  return { inBackground: (label: string, work: Promise<unknown>) => { background.work.push(work); inBackground(label, work); } };
});
vi.mock("@/lib/ops/alerts", () => ({ sendOps: vi.fn(async (text: string) => { if (staff.fail) throw new Error("no answer"); staff.sent.push(text); return true; }) }));
vi.mock("@/lib/server/rpc", () => ({ rpc: vi.fn(async () => chain.tx) }));

const k = () => Keypair.generate().publicKey.toBase58();
const SIG = (n: number) => `${"5".repeat(80)}${String(n + 1111111).replace(/0/g, "z")}`;

describe.skipIf(!url)("support and refunds", async () => {
  const { db } = await import("@/lib/server/db");
  const tickets = await import("@/app/api/support/tickets/route");
  const ticket = await import("@/app/api/support/tickets/[id]/route");
  const refunds = await import("@/app/api/admin/refunds/route");
  const { STAFF_MESSAGES_PER_HOUR } = await import("@/lib/support/tickets");

  const customer = await db.user.create({ data: { username: `cust${Date.now()}` } });
  const stranger = await db.user.create({ data: {} });
  const agent = await db.user.create({ data: {} });
  const wallet = k(), feeWallet = k(), paidAt = new Date("2026-12-20T10:00:00Z");
  await db.wallet.create({ data: { userId: customer.id, address: wallet, verifiedAt: new Date() } });
  // Paid with the linked wallet, without being signed in: still the customer's own payment.
  const receipt = await db.feeReceipt.create({ data: { feeKey: "token_creation", network: "devnet", payerWallet: wallet, treasury: feeWallet, lamports: 50_000_000n, signature: `sup-${Date.now()}`, paidAt, description: "Token creation" } });
  const number = `TEST-${String(receipt.number).padStart(6, "0")}`;

  const call = async (handler: unknown, path: string, method: string, body?: object, id = "") => {
    const res = await (handler as (r: NextRequest, c: object) => Promise<Response>)(new NextRequest(`http://localhost${path}`, { method, ...(body && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) }), { params: Promise.resolve({ id }) });
    return { status: res.status, body: await res.json() };
  };
  const as = (id: string, ...permissions: string[]) => { who.id = id; who.permissions = permissions; };
  const open = (o: object = {}) => call(tickets.POST, "/api/support/tickets", "POST", { subject: "Secret subject", category: "fees", body: "Please help me with this", ...o });
  const settle = async () => { while (background.work.length) await Promise.allSettled(background.work.splice(0)); }; // the message goes out after the answer
  const clearWindow = async () => { await db.rateLimitBucket.deleteMany({ where: { key: "support-staff" } }); (await import("@/lib/server/rate-limit")).__resetRateLimits(); };

  beforeEach(async () => { staff.sent = []; staff.fail = false; chain.tx = null; await db.supportTicket.deleteMany({ where: { userId: customer.id } }); await clearWindow(); as(customer.id); });
  afterAll(async () => {
    await clearWindow();
    await db.feeRefund.deleteMany({ where: { receiptId: receipt.id } });
    await db.feeReceipt.delete({ where: { id: receipt.id } });
    await db.user.deleteMany({ where: { id: { in: [customer.id, stranger.id, agent.id] } } });
  });

  it("tells staff about a new ticket: number, category and receipt, never the customer's words", async () => {
    const r = await open({ receiptId: receipt.id });
    expect(r.status).toBe(200);
    await settle();
    expect(staff.sent).toHaveLength(1);
    const [text] = staff.sent;
    for (const part of [`New ticket #${r.body.data.number}`, "category: fees · priority: normal", `receipt: ${number}`, `/app/admin?tab=support&ticket=${r.body.data.id}`]) expect(text).toContain(part);
    for (const secret of ["Secret subject", "Please help", customer.username!, wallet]) expect(text).not.toContain(secret);
    const seen = await call(ticket.GET, "/api/support/tickets/x", "GET", undefined, r.body.data.id);
    expect(seen.body.data.receipt).toMatchObject({ id: receipt.id, lamports: "50000000", refunds: [] });
  });

  it("refuses somebody else's receipt, and keeps the ticket when the message cannot be sent", async () => {
    as(stranger.id);
    expect((await open({ receiptId: receipt.id })).status).toBe(404);
    expect(await db.supportTicket.count({ where: { userId: stranger.id } })).toBe(0);
    as(customer.id);
    staff.fail = true;
    expect((await open()).status).toBe(200);
    await settle();
    expect(await db.supportTicket.count({ where: { userId: customer.id } })).toBe(1);
  });

  it("tells staff when the customer answers or reopens, not for more words in an open ticket, and stops at the hourly limit", async () => {
    const id = (await open()).body.data.id as string;
    const say = (body: string) => call(ticket.POST, "/api/support/tickets/x", "POST", { body }, id);
    await say("One more detail about it");
    await settle();
    expect(staff.sent).toHaveLength(1);
    as(agent.id, "admin.users.view", "admin.support.manage");
    expect((await say("Thanks, please send the date")).status).toBe(200);
    as(customer.id);
    await say("It was on the twentieth");
    await settle();
    expect(staff.sent.at(-1)).toContain("The customer answered in ticket #");
    await db.supportTicket.update({ where: { id }, data: { status: "resolved" } });
    expect((await call(ticket.PATCH, "/api/support/tickets/x", "PATCH", { status: "open" }, id)).status).toBe(200);
    await settle();
    expect(staff.sent).toHaveLength(3);
    expect(staff.sent.at(-1)).toContain("The customer reopened ticket #");
    await db.rateLimitBucket.update({ where: { key: "support-staff" }, data: { count: STAFF_MESSAGES_PER_HOUR - 1 } });
    for (const expected of [4, 4]) { await open(); await settle(); expect(staff.sent).toHaveLength(expected); }
    expect(staff.sent.at(-1)).toContain("No more messages of this kind in this hour");
  });

  const SYSTEM = "11111111111111111111111111111111";
  const sends = (o: { from?: string; to?: string; lamports?: number; at?: string; err?: unknown } = {}) => ({
    blockTime: Date.parse(o.at ?? "2026-12-21T10:00:00Z") / 1000, meta: { err: o.err ?? null, fee: 5_000, preBalances: [], postBalances: [], innerInstructions: [] },
    transaction: { message: { accountKeys: [], instructions: [{ programId: SYSTEM, parsed: { type: "transfer", info: { source: o.from ?? feeWallet, destination: o.to ?? wallet, lamports: o.lamports ?? 20_000_000 } } }] } },
  });
  const refund = (n: number, o: object = {}) => call(refunds.POST, "/api/admin/refunds", "POST", { receiptId: receipt.id, signature: SIG(n), reason: "Charged twice", ...o });

  it("records a refund as the network shows it, tells the customer, and shows it in the ticket", async () => {
    const id = (await open({ receiptId: receipt.id })).body.data.id as string;
    as(agent.id, "admin.users.view", "admin.support.manage");
    expect((await refund(1)).status).toBe(403); // answering tickets is not enough
    as(agent.id, "admin.users.view", "admin.fees.manage");
    chain.tx = sends();
    const r = await refund(1, { ticketId: id });
    expect(r.status).toBe(200);
    expect(await db.feeRefund.findFirst({ where: { signature: SIG(1) } })).toMatchObject({ receiptId: receipt.id, ticketId: id, fromWallet: feeWallet, toWallet: wallet, lamports: 20_000_000n, reason: "Charged twice", refundedAt: new Date("2026-12-21T10:00:00Z"), createdById: agent.id });
    expect(await db.notification.findFirst({ where: { userId: customer.id, title: "notifications.feeRefund.title" } })).toMatchObject({ data: { receipt: number, amount: "0.02" }, href: `/app/receipts/${receipt.id}` });
    expect((await call(ticket.GET, "/api/support/tickets/x", "GET", undefined, id)).body.data.receipt.refunds).toMatchObject([{ lamports: "20000000", reason: "Charged twice" }]);
    expect((await refund(1)).status).toBe(409); // the same transaction again
    chain.tx = sends({ lamports: 5_000_000 });
    expect((await refund(2)).status).toBe(200); // the rest, later
  });

  it("refuses what is no refund of this payment", async () => {
    as(agent.id, "admin.fees.manage");
    for (const [tx, n] of [[null, 10], [sends({ err: { InstructionError: [0, "Custom"] } }), 11], [sends({ to: k() }), 12], [sends({ from: k() }), 13], [sends({ at: "2026-12-19T10:00:00Z" }), 14]] as const) {
      chain.tx = tx;
      expect((await refund(n)).status, SIG(n)).toBe(400);
    }
    chain.tx = sends();
    expect((await refund(15, { ticketId: "not-a-ticket" })).status).toBe(404);
    expect((await refund(16, { receiptId: "not-a-receipt" })).status).toBe(404);
    expect(await db.feeRefund.count({ where: { signature: { in: [10, 11, 12, 13, 14, 15, 16].map(SIG) } } })).toBe(0);
  });

  it("takes back a wrong entry and keeps what it said in the audit log", async () => {
    as(agent.id, "admin.fees.manage");
    chain.tx = sends({ lamports: 1_000 });
    const id = (await refund(20)).body.data.refund.id as string;
    expect((await call(refunds.DELETE, `/api/admin/refunds?id=${id}`, "DELETE")).status).toBe(200);
    expect(await db.feeRefund.findUnique({ where: { id } })).toBeNull();
    expect((await db.auditLog.findFirst({ where: { actorId: agent.id, action: "admin.refund.removed" }, orderBy: { createdAt: "desc" } }))?.meta).toMatchObject({ lamports: "1000", signature: SIG(20), reason: "Charged twice" });
    expect((await call(refunds.DELETE, `/api/admin/refunds?id=${id}`, "DELETE")).status).toBe(404);
  });
});
