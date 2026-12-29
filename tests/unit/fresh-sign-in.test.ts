import { describe, expect, it } from "vitest";
import { ADMIN_FRESH_SIGN_IN_MS, PERMISSIONS, needsFreshSignIn } from "@/lib/auth/permissions";

describe("recent sign-in for administrative changes", () => {
  const now = Date.now();
  const at = (ms: number) => new Date(now - ms);
  it("asks for it on every permission that changes something, and on none that only reads", () => {
    const asked = PERMISSIONS.filter((p) => needsFreshSignIn(p, at(ADMIN_FRESH_SIGN_IN_MS + 1), now));
    expect(asked).toEqual(["admin.users.manage", "admin.support.manage", "admin.roles.manage", "admin.projects.moderate", "admin.launches.manage", "admin.fees.manage", "admin.settings.manage"]);
    for (const p of PERMISSIONS) expect(needsFreshSignIn(p, at(ADMIN_FRESH_SIGN_IN_MS - 1), now), p).toBe(false);
  });
});
