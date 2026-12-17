/**
 * BUG-010 regression: a RESTRICTED account (limited by an admin) could not create a project (POST /api/projects uses
 * requireActiveUser) but could still edit one, submit it for review, save launch parameters and attach a sale, because
 * those routes load the project with loadProject({ forEdit }) which only checked ownership. Removing a draft stays allowed.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ id: "", status: "ACTIVE" as "ACTIVE" | "RESTRICTED" }));
vi.mock("@/lib/server/session", () => ({
  getSession: vi.fn(async () => ({ user: { id: who.id, status: who.status }, permissions: [] })),
}));
vi.mock("@/lib/server/notify", () => ({ notify: vi.fn(async () => {}), broadcast: vi.fn(async () => {}) }));

describe.skipIf(!url)("RESTRICTED owners cannot change launchpad projects", async () => {
  const { db } = await import("@/lib/server/db");
  const project = await import("@/app/api/projects/[id]/route");
  const submit = await import("@/app/api/projects/[id]/submit/route");
  const launch = await import("@/app/api/projects/[id]/launch/route");
  const sale = await import("@/app/api/projects/[id]/sale/route");
  const owner = await db.user.create({ data: { status: "RESTRICTED" } });
  who.id = owner.id;
  const make = (status: "DRAFT" | "APPROVED") => db.project.create({ data: { slug: `restricted-${status}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ownerId: owner.id, name: "Restricted Test", tokenName: "RT", tokenSymbol: "RT", description: "test", status } });
  const approved = await make("APPROVED");
  const draft = await make("DRAFT");
  afterAll(async () => {
    await db.project.deleteMany({ where: { ownerId: owner.id } });
    await db.user.delete({ where: { id: owner.id } }).catch(() => {});
  });

  const req = (id: string, method: string, path = "", body: object = {}) =>
    new NextRequest(`http://localhost/api/projects/${id}${path}`, { method, body: method === "DELETE" ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } });
  const params = (id: string) => ({ params: Promise.resolve({ id }) });
  const code = async (r: Response) => ((await r.json()) as { error?: { code?: string } }).error?.code;

  it("refuses edit, submit, launch parameters and sale attachment with 403 and changes nothing", async () => {
    who.status = "RESTRICTED";
    for (const r of [
      await project.PATCH(req(approved.id, "PATCH", "", { name: "Changed" }), params(approved.id)),
      await submit.POST(req(draft.id, "POST", "/submit", { acceptTerms: "x" }), params(draft.id)),
      await launch.PUT(req(approved.id, "PUT", "/launch", {}), params(approved.id)),
      await sale.POST(req(approved.id, "POST", "/sale", {}), params(approved.id)),
    ]) {
      expect(r.status).toBe(403);
      expect(await code(r)).toBe("FORBIDDEN");
    }
    const after = await db.project.findUniqueOrThrow({ where: { id: approved.id }, include: { launches: true } });
    expect(after.status).toBe("APPROVED");
    expect(after.name).toBe("Restricted Test");
    expect(after.launches).toHaveLength(0);
  });

  it("an ACTIVE owner gets past the check (the body is then validated: 400, not 403)", async () => {
    who.status = "ACTIVE";
    const r = await project.PATCH(req(approved.id, "PATCH", "", {}), params(approved.id));
    expect(r.status).toBe(400);
  });

  it("a RESTRICTED owner can still delete their own draft", async () => {
    who.status = "RESTRICTED";
    const r = await project.DELETE(req(draft.id, "DELETE"), params(draft.id));
    expect(r.status).toBe(200);
    expect(await db.project.findUnique({ where: { id: draft.id } })).toBeNull();
  });
});
