/**
 * BUG-081: suspending or restricting an account closes every way in, not only the browser session. BUG-085: a listing
 * does not carry the moderators' note to its owner.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ status: "ACTIVE" }));
const db = vi.hoisted(() => ({
  apiKey: { findUnique: vi.fn(), update: vi.fn(async () => ({})) },
  session: { findUnique: vi.fn() },
  adminSecondFactor: { findUnique: vi.fn(async () => null) },
}));
const audit = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: (f: unknown) => f }));
vi.mock("@/lib/server/db", () => ({ db }));
vi.mock("@/lib/server/audit", () => ({ audit }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => ({ value: "t" }) })), headers: vi.fn(async () => new Headers()) }));

const { requireApiKey } = await import("@/lib/server/api-keys");
const { requirePermission } = await import("@/lib/server/session");
const { hasStaffAccess } = await import("@/lib/server/second-factor");
const { publicProject } = await import("@/lib/server/projects");
const { SERVED } = await import("@/lib/server/served");
const { __resetRateLimits } = await import("@/lib/server/rate-limit");

beforeEach(() => {
  __resetRateLimits(); vi.clearAllMocks();
  db.apiKey.findUnique.mockImplementation(async () => ({ id: "k", revokedAt: null, expiresAt: null, lastUsedAt: new Date(), scopes: ["account:read"], user: { id: "u", status: state.status } }));
  db.session.findUnique.mockImplementation(async () => ({
    id: "s", revokedAt: null, createdAt: new Date(), lastSeenAt: new Date(), expiresAt: new Date(Date.now() + 60_000),
    user: { id: "u", status: state.status, email: null, wallets: [], adminRoleId: "r", adminRole: { name: "Moderator", permissions: [{ permission: "admin.projects.view" }] } },
  }));
});

const key = new Request("https://x.test/api/v1/account", { headers: { authorization: `Bearer ozr_${"a".repeat(43)}` } });

describe("suspended and restricted accounts", () => {
  it.each([["ACTIVE", null], ["RESTRICTED", 403], ["SUSPENDED", 403], ["DELETED", 401]] as const)("an API key of a %s account", async (status, refused) => {
    state.status = status;
    if (refused) await expect(requireApiKey(key, "account:read")).rejects.toMatchObject({ status: refused });
    else expect(await requireApiKey(key, "account:read")).toEqual({ userId: "u", keyId: "k" });
  });

  it("a restricted administrator has no administrative powers", async () => {
    state.status = "ACTIVE";
    expect((await requirePermission("admin.projects.view")).user.id).toBe("u");
    state.status = "RESTRICTED";
    await expect(requirePermission("admin.projects.view")).rejects.toMatchObject({ status: 403 });
    const ctx = { session: { id: "s" }, permissions: ["admin.projects.view"] };
    expect(await hasStaffAccess({ ...ctx, user: { id: "u", status: "RESTRICTED" } }, "admin.projects.view")).toBe(false);
    expect(await hasStaffAccess({ ...ctx, user: { id: "u", status: "ACTIVE" } }, "admin.projects.view")).toBe(true);
  });

  it("asking again and again for a forbidden page does not fill the permanent log", async () => {
    state.status = "ACTIVE";
    for (let i = 0; i < 50; i++) await expect(requirePermission("admin.settings.manage")).rejects.toMatchObject({ status: 403 });
    expect(audit).toHaveBeenCalledTimes(20);
  });

  it("jobs do not work for suspended or deleted accounts", () => expect(SERVED).toEqual(["ACTIVE", "RESTRICTED"]));
});

it("a public listing has no moderators' note", () => {
  expect(publicProject({ name: "A", reviewNote: "internal", reviewedById: "mod" })).toEqual({ name: "A", reviewNote: null, reviewedById: null });
});
