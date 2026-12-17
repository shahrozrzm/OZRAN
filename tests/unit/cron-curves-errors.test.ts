/**
 * BUG-016 regression (one of four silent catches): the curve upkeep cron counted a curve whose sync threw as 0 synced,
 * with no log and nothing in its report, so a curve that kept failing was invisible. It is now logged and reported,
 * and the other curves are still synced. No database, no network.
 */
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { cronKey } from "@/lib/alerts/rules";

vi.mock("@/lib/env", async (orig) => ({ ...(await orig<typeof import("@/lib/env")>()), serverEnv: () => ({ sessionSecret: "test-session-secret-0123456789abcdef" }) }));
vi.mock("@/lib/server/db", () => ({ db: { bondingCurve: { findMany: vi.fn(async () => [
  { id: "1", address: "CurveOk1111111111111111111111111111111111111", lastSignature: null },
  { id: "2", address: "CurveBad111111111111111111111111111111111111", lastSignature: null },
]) } } }));
vi.mock("@/lib/server/curves", () => ({
  discoverCurves: vi.fn(async () => 0),
  discoverLocks: vi.fn(async () => 0),
  syncCurve: vi.fn(async (_n: string, c: { address: string }) => { if (c.address.startsWith("CurveBad")) throw new Error("RPC getSignaturesForAddress failed: 503"); return 3; }),
}));
vi.mock("@/lib/server/curve-migrator", () => ({ crankAllowed: (n: string) => n === "devnet", runMigrations: vi.fn(async () => []) }));
vi.mock("@/lib/server/launchpad-sale", () => ({ programDeployedOrUnknown: vi.fn(async () => true) }));

describe("POST /api/cron/curves when one curve fails to sync", () => {
  it("syncs the others, logs the failure and lists it in the report", async () => {
    const { POST } = await import("@/app/api/cron/curves/route");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const key = await cronKey("test-session-secret-0123456789abcdef");
    const res = await POST(new NextRequest("http://localhost/api/cron/curves", { method: "POST", headers: { "x-ozran-cron": key } }), { params: Promise.resolve({}) } as never);
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: { devnet: { synced: number; syncErrors?: { curve: string; error: string }[] } } };
    expect(data.devnet.synced).toBe(3);
    expect(data.devnet.syncErrors).toEqual([{ curve: "CurveBad111111111111111111111111111111111111", error: "RPC getSignaturesForAddress failed: 503" }]);
    expect(errors).toHaveBeenCalledWith("[cron/curves] sync failed", "devnet", "CurveBad111111111111111111111111111111111111", "RPC getSignaturesForAddress failed: 503");
    errors.mockRestore();
  });
});
