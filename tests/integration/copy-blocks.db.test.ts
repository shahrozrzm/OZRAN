/**
 * Copy-trading block-list admin API (docs/COPY_BOT_UPGRADE_PLAN.md, stage A1): add, refuse duplicates and bad input,
 * remove, and write an audit entry for each change.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ id: "", perms: ["admin.settings.manage"] as string[] }));
vi.mock("@/lib/server/session", () => ({
  requirePermission: vi.fn(async (p: string) => {
    if (!who.perms.includes(p)) { const { Errors } = await import("@/lib/server/api"); throw Errors.forbidden("Missing permission"); }
    return { user: { id: who.id }, permissions: who.perms };
  }),
}));

const MINT = "So11111111111111111111111111111111111111112";

describe.skipIf(!url)("copy-trading block-list API", async () => {
  const { db } = await import("@/lib/server/db");
  const list = await import("@/app/api/admin/copy-blocks/route");
  const one = await import("@/app/api/admin/copy-blocks/[id]/route");
  const user = await db.user.create({ data: {} });
  who.id = user.id;
  afterAll(async () => {
    await db.copyBlock.deleteMany({ where: { createdById: user.id } });
    await db.auditLog.deleteMany({ where: { actorId: user.id } });
    await db.user.delete({ where: { id: user.id } });
  });
  const post = (body: object) => list.POST(new NextRequest("http://localhost/api/admin/copy-blocks", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({}) });

  it("adds a block, refuses a duplicate, and audits it", async () => {
    const r = await post({ kind: "mint", value: MINT, network: "devnet", reason: "test entry" });
    expect(r.status).toBe(200);
    expect((await post({ kind: "mint", value: MINT, network: "devnet", reason: "again" })).status).toBe(409);
    expect(await db.auditLog.count({ where: { actorId: user.id, action: "admin.copyBlock.added" } })).toBe(1);
    // Blocking it on another network widens the one row to all networks; after that every block of it is a duplicate.
    const w = await post({ kind: "mint", value: MINT, network: "mainnet", reason: "rug on mainnet too" });
    expect(w.status).toBe(200);
    expect(await db.copyBlock.findMany({ where: { kind: "mint", value: MINT } })).toMatchObject([{ network: null, reason: "rug on mainnet too" }]);
    expect(await db.auditLog.count({ where: { actorId: user.id, action: "admin.copyBlock.widened" } })).toBe(1);
    expect((await post({ kind: "mint", value: MINT, network: "devnet", reason: "again" })).status).toBe(409);
    const got = await (await list.GET(new NextRequest("http://localhost/api/admin/copy-blocks"), { params: Promise.resolve({}) })).json();
    expect(JSON.stringify(got)).toContain(MINT);
  });

  it("refuses an invalid address, a bad kind and an empty reason", async () => {
    expect((await post({ kind: "mint", value: "not-an-address", network: null, reason: "bad" })).status).toBe(400);
    expect((await post({ kind: "wallet", value: MINT, network: null, reason: "bad kind" })).status).toBe(400);
    expect((await post({ kind: "leader", value: MINT, network: null, reason: "" })).status).toBe(400);
  });

  it("removes a block and audits it", async () => {
    const row = await db.copyBlock.findFirstOrThrow({ where: { createdById: user.id } });
    const r = await one.DELETE(new NextRequest(`http://localhost/api/admin/copy-blocks/${row.id}`, { method: "DELETE" }), { params: Promise.resolve({ id: row.id }) });
    expect(r.status).toBe(200);
    expect(await db.copyBlock.findUnique({ where: { id: row.id } })).toBeNull();
    expect(await db.auditLog.count({ where: { actorId: user.id, action: "admin.copyBlock.removed" } })).toBe(1);
    // Removing it again (a second admin at the same moment) is "not found", not a server error.
    expect((await one.DELETE(new NextRequest(`http://localhost/api/admin/copy-blocks/${row.id}`, { method: "DELETE" }), { params: Promise.resolve({ id: row.id }) })).status).toBe(404);
  });

  it("refuses without the settings permission", async () => {
    who.perms = ["admin.access"];
    try { expect((await post({ kind: "mint", value: MINT, network: null, reason: "no perm" })).status).toBe(403); }
    finally { who.perms = ["admin.settings.manage"]; }
  });
});
