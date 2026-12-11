import { expect, test } from "@playwright/test";
import { signIn, sql } from "./helpers";

// Uses the launchpadNew switch: no other e2e test starts an on-chain sale, so pausing it cannot disturb them.
test("monitoring tab: emergency switch round trip, audit chain check, admin-only", async ({ page, context, baseURL }) => {
  const headers = { Origin: baseURL! };
  const { address } = await signIn(page.request, context, baseURL!);
  expect((await page.request.get("/api/admin/alerts")).status()).toBe(403);
  expect((await page.request.put("/api/admin/emergency", { headers, data: { switch: "launchpadNew", paused: true, reason: "nope nope" } })).status()).toBe(403);
  const [{ id: userId }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]);
  await sql(`INSERT INTO "AdminRole" (id, name, description) VALUES ('e2e_ops', 'E2E Ops', 'test') ON CONFLICT (name) DO NOTHING`);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT 'e2e_ops_' || p, r.id, p FROM "AdminRole" r, unnest(ARRAY['admin.access','admin.audit.view','admin.settings.manage']) p WHERE r.name = 'E2E Ops' ON CONFLICT DO NOTHING`);
  await sql(`UPDATE "User" SET "adminRoleId" = (SELECT id FROM "AdminRole" WHERE name = 'E2E Ops') WHERE id = $1`, [userId]);
  try {
    // A reason is required to pause.
    expect((await page.request.put("/api/admin/emergency", { headers, data: { switch: "launchpadNew", paused: true } })).status()).toBe(400);

    await page.goto("/app/admin?tab=ops");
    const row = page.getByTestId("switch-launchpadNew");
    await expect(row).toContainText("Active");
    await page.getByTestId("switch-launchpadNew-toggle").click();
    await expect(page.getByTestId("switch-confirm")).toBeDisabled();
    await page.getByTestId("switch-reason").fill("e2e incident drill");
    await page.getByTestId("switch-confirm").click();
    await expect(row).toContainText("Paused");
    await expect(row).toContainText("e2e incident drill");

    const pub = await (await page.request.get("/api/platform/emergency")).json();
    expect(pub.data.paused.launchpadNew).toBe(true);
    const [entry] = await sql<{ severity: string; hash: string | null }>(`SELECT severity, hash FROM "AuditLog" WHERE "actorId" = $1 AND action = 'admin.emergency.paused' ORDER BY "createdAt" DESC LIMIT 1`, [userId]);
    expect(entry.severity).toBe("critical");
    expect(entry.hash).toMatch(/^[0-9a-f]{64}$/);

    await page.getByTestId("switch-launchpadNew-toggle").click();
    await page.getByTestId("switch-confirm").click();
    await expect(row).toContainText("Active");

    await page.getByTestId("audit-verify").click();
    await expect(page.getByTestId("audit-verify-result")).toContainText("hash chain verified");
    await expect(page.getByTestId("ops-alerts")).toContainText("launchpadNew");
  } finally {
    await page.request.put("/api/admin/emergency", { headers, data: { switch: "launchpadNew", paused: false } });
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE id = $1`, [userId]);
  }
});
