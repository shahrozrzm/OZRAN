/**
 * Two people, or two tabs, that decide about the same thing in the same instant or on an outdated page (BUG-043 to 046):
 * a project is approved only as the reviewer saw it, its sale parameters cannot change behind a decision or be saved
 * twice, a used recovery code stays used, and two Super Admins cannot remove each other.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { codeAt, stepAt } from "@/lib/totp";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;
process.env.SESSION_SECRET ??= "test-only-not-a-real-secret-0123456789abcdef";

vi.mock("server-only", () => ({}));
type Who = { user: { id: string; status: string; adminRoleId: string | null; adminRole: { name: string } | null }; permissions: string[] };
const who = vi.hoisted(() => ({ staff: null as unknown, owner: null as unknown }));
vi.mock("@/lib/server/session", async (orig) => ({
  ...(await orig<typeof import("@/lib/server/session")>()),
  getSession: vi.fn(async () => who.owner),
  requireUser: vi.fn(async () => who.staff),
  requireActiveUser: vi.fn(async () => who.owner),
  requirePermission: vi.fn(async () => who.staff),
}));
vi.mock("@/lib/server/notify", () => ({ notify: vi.fn(async () => {}), broadcast: vi.fn(async () => {}) }));

const send = (path: string, method: string, body?: object) => new NextRequest(`http://localhost${path}`, { method, body: body && JSON.stringify(body), headers: { "content-type": "application/json" } });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe.skipIf(!url)("decisions in the same instant or on an outdated page", async () => {
  const { db } = await import("@/lib/server/db");
  const { ensureRole, SUPER_ADMIN } = await import("@/lib/server/session");
  const review = await import("@/app/api/admin/projects/[id]/review/route");
  const project = await import("@/app/api/projects/[id]/route");
  const launch = await import("@/app/api/projects/[id]/launch/route");
  const superRole = await ensureRole(SUPER_ADMIN);
  const made: string[] = [];
  const person = async (roleId: string | null = null) => { const u = await db.user.create({ data: { adminRoleId: roleId } }); made.push(u.id); return u; };
  const as = (id: string, permissions: string[] = [], role: { id: string; name: string } | null = null): Who => ({ user: { id, status: "ACTIVE", adminRoleId: role?.id ?? null, adminRole: role && { name: role.name } }, permissions });
  const owner = await person();
  const staff = await person();
  beforeEach(() => { who.owner = as(owner.id); who.staff = as(staff.id, ["admin.projects.view", "admin.projects.moderate"]); });
  afterAll(async () => {
    await db.project.deleteMany({ where: { ownerId: owner.id } });
    await db.user.deleteMany({ where: { id: { in: made } } });
  });

  const make = (status: "DRAFT" | "PENDING_REVIEW" | "APPROVED") => db.project.create({ data: { slug: `decide-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ownerId: owner.id, name: "Honest name", tokenName: "DC", tokenSymbol: "DC", description: "The text the reviewer read, long enough.", status } });
  const now = (id: string) => db.project.findUniqueOrThrow({ where: { id }, include: { launches: true } });
  const decide = (id: string, body: object) => review.POST(send(`/api/admin/projects/${id}/review`, "POST", body), ctx(id));
  const sale = (hardCap: string) => ({
    model: "PUBLIC", acceptedMint: "So11111111111111111111111111111111111111112", hardCap, minContribution: "1", maxContribution: "100", tokenAllocation: "1000", liquidityPercent: 50,
    startsAt: new Date(Date.now() + 86_400_000).toISOString(), endsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
  });
  const plan = (id: string, hardCap = "1000") => launch.PUT(send(`/api/projects/${id}/launch`, "PUT", sale(hardCap)), ctx(id));

  it("a project that its owner changed after the reviewer opened it is not approved (BUG-043)", async () => {
    const seen = await make("PENDING_REVIEW");
    const edit = await project.PATCH(send(`/api/projects/${seen.id}`, "PATCH", { name: "Other name", tokenName: "DC", tokenSymbol: "DC", network: "devnet", description: "Something the reviewer has never seen, also long enough for the form." }), ctx(seen.id));
    expect(edit.status).toBe(200);
    expect((await decide(seen.id, { decision: "approve", seen: seen.updatedAt.toISOString() })).status).toBe(409);
    expect((await decide(seen.id, { decision: "approve" })).status).toBe(409); // a page from before this rule
    expect((await now(seen.id)).status).toBe("PENDING_REVIEW");
    expect((await decide(seen.id, { decision: "approve", seen: (await now(seen.id)).updatedAt.toISOString() })).status).toBe(200);
  });

  it("changed sale parameters count as a change too (BUG-043)", async () => {
    const seen = await make("PENDING_REVIEW");
    expect((await plan(seen.id)).status).toBe(200);
    expect((await decide(seen.id, { decision: "approve", seen: seen.updatedAt.toISOString() })).status).toBe(409);
  });

  it("sale parameters saved in the same instant as the approval are never public unreviewed (BUG-043)", async () => {
    for (let round = 0; round < 8; round++) {
      const p = await make("PENDING_REVIEW");
      const [a, b] = await Promise.all([decide(p.id, { decision: "approve", seen: p.updatedAt.toISOString() }), plan(p.id)]);
      expect([200, 409]).toContain(a.status);
      const after = await now(p.id);
      if (b.status === 200) expect(after.status).toBe("PENDING_REVIEW");
      else expect(after.launches).toHaveLength(0);
    }
  });

  it("the plan of a sale saved twice at once is one plan (BUG-044)", async () => {
    for (const status of ["DRAFT", "APPROVED"] as const) {
      const p = await make(status);
      const r = await Promise.all(["1000", "2000", "3000", "4000"].map((cap) => plan(p.id, cap)));
      expect(r.map((x) => x.status)).toEqual([200, 200, 200, 200]);
      expect((await now(p.id)).launches).toHaveLength(1);
    }
  });

  it("a project that was approved meanwhile is not deleted", async () => {
    const p = await make("DRAFT");
    const { loadProject } = await import("@/lib/server/projects");
    await loadProject(p.id); // the owner's page still shows a draft
    const find = vi.spyOn(db.project, "findFirst").mockImplementationOnce((async () => ({ ...p, launches: [], owner: { id: owner.id, profile: null } })) as never);
    await db.project.update({ where: { id: p.id }, data: { status: "APPROVED" } });
    expect((await project.DELETE(send(`/api/projects/${p.id}`, "DELETE"), ctx(p.id))).status).toBe(409);
    find.mockRestore();
    expect((await now(p.id)).status).toBe("APPROVED");
  });

  it("changing something that is deleted in the same instant answers \"not found\", not a server error (BUG-048)", async () => {
    const follows = await import("@/app/api/copy-trade/follows/[id]/route");
    const { requireUser } = await import("@/lib/server/session");
    vi.mocked(requireUser).mockResolvedValue(as(owner.id) as never);
    const seen = new Set<number>();
    for (let round = 0; round < 25; round++) {
      const f = await db.copyFollow.create({ data: { userId: owner.id, network: "devnet", label: "x", address: `deleted-${Date.now()}-${round}` } });
      const [change] = await Promise.all([follows.PATCH(send(`/api/copy-trade/follows/${f.id}`, "PATCH", { enabled: false }), ctx(f.id)), follows.DELETE(send(`/api/copy-trade/follows/${f.id}`, "DELETE"), ctx(f.id))]);
      seen.add(change.status);
    }
    expect([...seen].filter((s) => s !== 200 && s !== 404)).toEqual([]);
    vi.mocked(requireUser).mockImplementation(async () => who.staff as never);
  });

  it("two recovery codes used at once are both used up (BUG-045)", async () => {
    const f = await import("@/lib/server/second-factor");
    for (let round = 0; round < 5; round++) {
      const u = await person(superRole.id);
      const s = await db.session.create({ data: { userId: u.id, tokenHash: `t-${u.id}`, method: "wallet", expiresAt: new Date(Date.now() + 60_000) } });
      const secret = await f.beginSecondFactor(u.id);
      const codes = await f.confirmSecondFactor(u.id, s.id, codeAt(secret, stepAt()));
      const use = (c: string) => f.verifySecondFactor(u.id, s.id, c).then(() => true, () => false);
      expect(await Promise.all(codes.slice(0, 4).map(use))).toEqual([true, true, true, true]);
      expect((await f.secondFactorState(u.id, s.id)).recoveryLeft).toBe(codes.length - 4);
      expect(await Promise.all(codes.slice(0, 4).map(use))).toEqual([false, false, false, false]);
    }
  });

  it("two Super Admins who remove each other at once: one of them stays (BUG-046)", async () => {
    const users = await import("@/app/api/admin/users/[id]/route");
    const { requirePermission, requireUser } = await import("@/lib/server/session");
    for (let round = 0; round < 5; round++) {
      const pair = [await person(superRole.id), await person(superRole.id)];
      const remove = async (by: string, id: string, body: object) => {
        const c = as(by, ["admin.users.manage", "admin.roles.manage"], superRole) as never;
        vi.mocked(requireUser).mockResolvedValueOnce(c); vi.mocked(requirePermission).mockResolvedValueOnce(c);
        return (await users.PATCH(send(`/api/admin/users/${id}`, "PATCH", body), ctx(id))).status;
      };
      const body = round % 2 ? { roleId: null } : { status: "SUSPENDED" };
      const [a, b] = pair.map((u) => u.id);
      expect((await Promise.all([remove(a, b, body), remove(b, a, body)])).sort()).toEqual([200, 403]);
      expect(await db.user.count({ where: { id: { in: [a, b] }, status: "ACTIVE", adminRoleId: superRole.id } })).toBe(1);
    }
  });
});
