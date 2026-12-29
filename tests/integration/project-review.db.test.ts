/**
 * Project verification against a real database: the review route's transition rules, the review history it records,
 * and the public history endpoint (notes hidden from the public, shown to the owner).
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ admin: "", viewer: null as null | { id: string; perms: string[] } }));
vi.mock("@/lib/server/session", () => ({
  requirePermission: vi.fn(async () => ({ user: { id: who.admin }, permissions: ["admin.projects.moderate", "admin.projects.view"] })),
  getSession: vi.fn(async () => (who.viewer ? { user: { id: who.viewer.id }, permissions: who.viewer.perms } : null)),
}));
// Notifications are not under test here (they have their own tests); keep them from writing to other users.
vi.mock("@/lib/server/notify", () => ({ notify: vi.fn(async () => {}), broadcast: vi.fn(async () => {}) }));

describe.skipIf(!url)("project verification (review route + public history)", async () => {
  const { db } = await import("@/lib/server/db");
  const review = await import("@/app/api/admin/projects/[id]/review/route");
  const history = await import("@/app/api/projects/[id]/reviews/route");
  const admin = await db.user.create({ data: {} });
  const owner = await db.user.create({ data: {} });
  who.admin = admin.id;
  const slug = `review-test-${Date.now()}`;
  const p = await db.project.create({ data: { slug, ownerId: owner.id, name: "Review Test", tokenName: "RT", tokenSymbol: "RT", description: "test", status: "DRAFT" } });
  afterAll(async () => {
    await db.project.delete({ where: { id: p.id } }).catch(() => {});
    await db.user.deleteMany({ where: { id: { in: [admin.id, owner.id] } } });
  });

  // An approval names the version the reviewer saw (BUG-043); here always the present one.
  const decide = async (body: { decision: string; note?: string; checklist?: object }) => post(body.decision === "approve" ? { ...body, seen: (await db.project.findUniqueOrThrow({ where: { id: p.id } })).updatedAt.toISOString() } : body);
  const post = (body: object) => review.POST(new NextRequest(`http://localhost/api/admin/projects/${p.id}/review`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: p.id }) });
  const read = async () => {
    const r = await history.GET(new NextRequest(`http://localhost/api/projects/${p.id}/reviews`), { params: Promise.resolve({ id: p.id }) });
    return { status: r.status, body: r.status === 200 ? ((await r.json()) as { data?: unknown }).data ?? null : null } as { status: number; body: null | { status: string; items: { from: string; to: string; note: string | null; checklist: Record<string, boolean> | null; byReviewer: boolean }[] } };
  };
  const status = async () => (await db.project.findUniqueOrThrow({ where: { id: p.id } })).status;

  it("a draft cannot be approved, and an unreviewed project is not public", async () => {
    expect((await decide({ decision: "approve" })).status).toBe(400);
    who.viewer = null;
    expect((await read()).status).toBe(404);
    who.viewer = { id: owner.id, perms: [] };
    expect((await read()).body?.status).toBe("DRAFT");
  });

  it("approval from review records the full checklist; the public sees it but not notes", async () => {
    await db.project.update({ where: { id: p.id }, data: { status: "PENDING_REVIEW" } });
    const checklist = { identity: true, website: true, socials: false, team: false, tokenomics: true, mintAuthority: true, liquidityPlan: false, vestingDisclosed: false };
    expect((await decide({ decision: "approve", note: "internal note", checklist })).status).toBe(200);
    expect(await status()).toBe("APPROVED");
    who.viewer = null;
    const pub = await read();
    expect(pub.status).toBe(200);
    const last = pub.body!.items.at(-1)!;
    expect(last).toMatchObject({ from: "PENDING_REVIEW", to: "APPROVED", byReviewer: true, note: null });
    expect(last.checklist).toEqual(checklist);
    who.viewer = { id: owner.id, perms: [] };
    expect((await read()).body!.items.at(-1)!.note).toBe("internal note");
  });

  it("a checklist with an unknown item is refused", async () => {
    expect((await decide({ decision: "feature", checklist: { audited: true } })).status).toBe(400);
  });

  it("suspend needs a reason and removes featured; reinstate goes back to review, not to approved", async () => {
    expect((await decide({ decision: "feature" })).status).toBe(200);
    expect((await decide({ decision: "suspend" })).status).toBe(400);
    expect((await decide({ decision: "suspend", note: "reports of a fake team" })).status).toBe(200);
    const s = await db.project.findUniqueOrThrow({ where: { id: p.id } });
    expect(s.status).toBe("SUSPENDED");
    expect(s.featured).toBe(false);
    expect((await decide({ decision: "approve" })).status).toBe(400);
    expect((await decide({ decision: "reinstate" })).status).toBe(200);
    expect(await status()).toBe("PENDING_REVIEW");
    expect((await decide({ decision: "reinstate" })).status).toBe(400);
  });

  it("reject needs a reason; every status change is in the history, in order", async () => {
    expect((await decide({ decision: "reject" })).status).toBe(400);
    expect((await decide({ decision: "reject", note: "no website" })).status).toBe(200);
    const rows = await db.projectReview.findMany({ where: { projectId: p.id }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => `${r.fromStatus}>${r.toStatus}`)).toEqual(["PENDING_REVIEW>APPROVED", "APPROVED>SUSPENDED", "SUSPENDED>PENDING_REVIEW", "PENDING_REVIEW>REJECTED"]);
    expect(rows.every((r) => r.reviewerId === admin.id)).toBe(true);
  });

  it("a rejected project cannot be rejected again or suspended twice; a listed one is suspended, not rejected", async () => {
    expect((await decide({ decision: "reject", note: "again" })).status).toBe(400);
    await db.project.update({ where: { id: p.id }, data: { status: "APPROVED" } });
    expect((await decide({ decision: "reject", note: "use suspend" })).status).toBe(400);
    expect((await decide({ decision: "suspend", note: "x" })).status).toBe(200);
    expect((await decide({ decision: "suspend", note: "x" })).status).toBe(400);
    await db.projectReview.deleteMany({ where: { projectId: p.id } });
  });

  it("two simultaneous approvals: exactly one applies, recorded once", async () => {
    await db.project.update({ where: { id: p.id }, data: { status: "PENDING_REVIEW" } });
    const res = await Promise.all([decide({ decision: "approve" }), decide({ decision: "approve" })]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
    const rows = await db.projectReview.findMany({ where: { projectId: p.id } });
    expect(rows.map((r) => `${r.fromStatus}>${r.toStatus}`)).toEqual(["PENDING_REVIEW>APPROVED"]);
  });

  it("an owner edit of an approved listing sends it back to review and records why", async () => {
    const edit = await import("@/app/api/projects/[id]/route");
    who.viewer = { id: owner.id, perms: [] };
    const body = { name: "Review Test 2", tokenName: "RT", tokenSymbol: "RT", network: "devnet", description: "An edited description that is certainly longer than forty characters." };
    const r = await edit.PATCH(new NextRequest(`http://localhost/api/projects/${p.id}`, { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: p.id }) });
    expect(r.status).toBe(200);
    expect(await status()).toBe("PENDING_REVIEW");
    const last = (await read()).body!.items.at(-1)!;
    expect(last).toMatchObject({ from: "APPROVED", to: "PENDING_REVIEW", byReviewer: false });
    expect(last.note).toMatch(/Edited by the owner/);
    expect((await db.project.findUniqueOrThrow({ where: { id: p.id } })).name).toBe("Review Test 2");
  });
});
