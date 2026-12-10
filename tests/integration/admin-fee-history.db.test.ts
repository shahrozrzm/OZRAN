/**
 * Every fee change made in the admin panel must appear in the fee history (audit log), against the real Postgres
 * schema. Reported from production: changes made on 2026-12-10 did not show in the history.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/server/session", () => ({
  requirePermission: vi.fn(async () => ({ user: { id: who.id }, permissions: ["admin.fees.view", "admin.fees.manage"] })),
}));

describe.skipIf(!url)("admin fee history", async () => {
  const { db } = await import("@/lib/server/db");
  const fees = await import("@/app/api/admin/fees/route");
  const history = await import("@/app/api/admin/fees/history/route");
  const user = await db.user.create({ data: {} });
  who.id = user.id;
  const before = await db.platformFee.findMany({ where: { key: { startsWith: "trading_bps" } } });
  afterAll(async () => {
    await db.platformFee.deleteMany({ where: { key: { startsWith: "trading_bps" } } });
    for (const r of before) await db.platformFee.create({ data: r });
    await db.auditLog.deleteMany({ where: { actorId: user.id } });
    await db.user.delete({ where: { id: user.id } });
  });

  const put = (body: object) => fees.PUT(new NextRequest("http://localhost/api/admin/fees", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({}) });

  it("records each change and lists it newest first", async () => {
    const treasury = "DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5";
    expect((await put({ fee: "trading_bps", network: "devnet", amount: "30", treasury, enabled: true })).status).toBe(200);
    expect((await put({ fee: "trading_bps", network: "devnet", amount: "40", treasury, enabled: true })).status).toBe(200);
    const res = await history.GET(new NextRequest("http://localhost/api/admin/fees/history"), { params: Promise.resolve({}) });
    const body = await res.json() as { data: { items: { key: string; meta: { after: { bps: number } } }[] } };
    const mine = body.data.items.filter((i) => i.key === "trading_bps:devnet").slice(0, 2);
    expect(mine.map((i) => i.meta.after.bps)).toEqual([40, 30]);
  });
});
