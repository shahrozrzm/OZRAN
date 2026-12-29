/** Expense ledger API against Postgres: permissions, validation, void (not delete), audit, and the revenue tab's finance block. */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ id: "", perms: ["admin.access", "admin.reports.view", "admin.fees.manage"] as string[] }));
vi.mock("@/lib/server/session", () => ({
  requirePermission: vi.fn(async (p: string) => {
    if (!who.perms.includes(p)) { const { Errors } = await import("@/lib/server/api"); throw Errors.forbidden("Missing permission"); }
    return { user: { id: who.id }, permissions: who.perms };
  }),
}));
vi.mock("@/lib/server/rpc", () => ({ rpc: vi.fn(async () => ({ value: 0 })) }));

describe.skipIf(!url)("expense ledger API", async () => {
  const { db } = await import("@/lib/server/db");
  const list = await import("@/app/api/admin/expenses/route");
  const one = await import("@/app/api/admin/expenses/[id]/route");
  const revenue = await import("@/app/api/admin/revenue/route");
  const user = await db.user.create({ data: {} });
  who.id = user.id;
  const marker = `e2e-exp-${Date.now()}`;
  afterAll(async () => { await db.user.delete({ where: { id: user.id } }); });
  const ctx = { params: Promise.resolve({}) };
  const post = (body: object) => list.POST(new NextRequest("http://localhost/api/admin/expenses", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), ctx);

  it("records, refuses bad input, voids once and never deletes", async () => {
    expect((await post({ incurredAt: "2026-01-02", category: "hosting", description: marker, currency: "USD", amount: "12.345" })).status).toBe(400);
    expect((await post({ incurredAt: "2026-01-02", category: "bogus", description: marker, currency: "USD", amount: "1" })).status).toBe(400);
    const r = await post({ incurredAt: "2026-01-02T12:00:00Z", category: "hosting", description: marker, currency: "USD", amount: "12.34" });
    expect(r.status).toBe(200);
    const { data } = await r.json();
    expect(data.item.amount).toBe("1234");
    const patch = (reason: string) => one.PATCH(new NextRequest(`http://localhost/api/admin/expenses/${data.item.id}`, { method: "PATCH", body: JSON.stringify({ reason }), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: data.item.id }) });
    expect((await patch("x")).status).toBe(400);
    expect((await patch("typo in amount")).status).toBe(200);
    expect((await patch("again please")).status).toBe(409);
    await expect(db.expense.delete({ where: { id: data.item.id } })).rejects.toThrow(/void/);
    expect(await db.auditLog.count({ where: { actorId: user.id, action: { in: ["admin.expense.created", "admin.expense.voided"] } } })).toBe(2);
  });

  it("refuses writes without admin.fees.manage", async () => {
    who.perms = ["admin.access", "admin.reports.view"];
    try { expect((await post({ incurredAt: "2026-01-02", category: "rpc", description: marker, currency: "SOL", amount: "1" })).status).toBe(403); }
    finally { who.perms = ["admin.access", "admin.reports.view", "admin.fees.manage"]; }
  });

  it("revenue returns sources and a finance block per period", async () => {
    const res = await revenue.GET(new NextRequest("http://localhost/api/admin/revenue?network=mainnet&period=all"), ctx);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(Array.isArray(data.bySource)).toBe(true);
    expect(data.finance).toHaveProperty("netLamports");
    expect(typeof data.finance.expensesUsd).toBe("string");
    const dev = await (await revenue.GET(new NextRequest("http://localhost/api/admin/revenue?network=devnet&period=month"), ctx)).json();
    expect(dev.data.finance.netLamports).toBeNull();
  });
});
