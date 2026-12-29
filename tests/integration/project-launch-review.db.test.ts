/**
 * BUG-014 regression: PUT /api/projects/[id]/launch on an APPROVED project saved the new launch parameters first and
 * then moved the project back to review with `.catch(() => null)`. Any failure of that move (not only the concurrent-edit
 * conflict it was meant for) was ignored: the reply was 200 and the listing stayed APPROVED with unreviewed parameters.
 * Now the move comes first and a failure stops the request before anything is saved.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ id: "", failTransition: false }));
vi.mock("@/lib/server/session", () => ({
  getSession: vi.fn(async () => ({ user: { id: who.id, status: "ACTIVE" }, permissions: [] })),
}));
vi.mock("@/lib/server/projects", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/projects")>();
  return {
    ...real,
    transitionProject: vi.fn(async (...a: Parameters<typeof real.transitionProject>) => {
      if (who.failTransition) throw new Error("database unavailable");
      return real.transitionProject(...a);
    }),
  };
});

describe.skipIf(!url)("launch parameters on an approved project", async () => {
  const { db } = await import("@/lib/server/db");
  const launch = await import("@/app/api/projects/[id]/launch/route");
  const owner = await db.user.create({ data: {} });
  who.id = owner.id;
  const make = () => db.project.create({ data: { slug: `launch-review-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ownerId: owner.id, name: "Launch Review", tokenName: "LR", tokenSymbol: "LR", description: "test", status: "APPROVED" } });
  afterAll(async () => {
    await db.project.deleteMany({ where: { ownerId: owner.id } });
    await db.user.delete({ where: { id: owner.id } }).catch(() => {});
  });

  const body = {
    model: "PUBLIC", acceptedMint: "So11111111111111111111111111111111111111112",
    hardCap: "1000", minContribution: "1", maxContribution: "100", tokenAllocation: "1000", liquidityPercent: 50,
    startsAt: new Date(Date.now() + 86_400_000).toISOString(), endsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
  };
  const put = (id: string) => launch.PUT(
    new NextRequest(`http://localhost/api/projects/${id}/launch`, { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    { params: Promise.resolve({ id }) },
  );

  it("moves the project back to review and saves the parameters", async () => {
    who.failTransition = false;
    const p = await make();
    const r = await put(p.id);
    expect(r.status).toBe(200);
    const after = await db.project.findUniqueOrThrow({ where: { id: p.id }, include: { launches: true } });
    expect(after.status).toBe("PENDING_REVIEW");
    expect(after.launches).toHaveLength(1);
  });

  it("when the move to review fails, answers with an error and saves nothing", async () => {
    who.failTransition = true;
    const p = await make();
    const r = await put(p.id);
    expect(r.status).toBe(500);
    const after = await db.project.findUniqueOrThrow({ where: { id: p.id }, include: { launches: true } });
    expect(after.status).toBe("APPROVED");
    expect(after.launches).toHaveLength(0);
  });
});
