import { expect, test } from "@playwright/test";
import { sql } from "./helpers";

test.describe("Security Center, health and request ids", () => {
  test("health: liveness answers without the database, readiness checks it, ids are echoed", async ({ request }) => {
    const live = await request.get("/api/health");
    expect(live.status()).toBe(200);
    const body = await live.json();
    expect(body).toMatchObject({ ok: true, status: "live", service: "ozran-web" });
    expect(typeof body.mainnetEnabled).toBe("boolean");
    expect(live.headers()["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(live.headers()["cache-control"]).toContain("no-store");

    const ready = await request.get("/api/health?ready=1", { headers: { "x-request-id": "e2e-trace-0001" } });
    expect(ready.status()).toBe(200);
    expect(await ready.json()).toMatchObject({ ok: true, status: "ready", requestId: "e2e-trace-0001", checks: { database: { ok: true } } });
    expect(ready.headers()["x-request-id"]).toBe("e2e-trace-0001");

    // A malformed incoming id is replaced, never reflected.
    const bad = await request.get("/api/health", { headers: { "x-request-id": "bad id <x>" } });
    expect(bad.headers()["x-request-id"]).not.toContain("<");
  });

  test("the page states audit and Mainnet status honestly and reads programs from the chain", async ({ page, request }) => {
    const { mainnetEnabled } = await (await request.get("/api/health")).json();
    await page.goto("/security");
    await expect(page.getByRole("heading", { level: 1, name: "Security Center" })).toBeVisible();
    await expect(page.getByTestId("fact-audit")).toContainText("Not audited yet");
    // Must match the deployment's real switch (production: off), never a fixed claim.
    await expect(page.getByTestId("fact-mainnet")).toContainText(mainnetEnabled ? "Switched on" : "Switched off");
    await expect(page.getByTestId("fact-chain")).toContainText(/Hash chain intact|Not checked/);
    const programs = page.getByTestId("security-programs");
    await expect(programs).toContainText("Launchpad and bonding curves");
    await expect(programs).toContainText("9Zi8…XMW3");
    await expect(page.getByTestId("security-powers")).toContainText("no program instruction gives operators that power");
  });

  test("a published incident appears with its timeline, translated, and fits a phone", async ({ page }) => {
    test.setTimeout(90_000);
    const id = `e2e_inc_${Date.now()}`;
    // One statement, so the 30 s public cache can never hold the incident without its updates.
    await sql(
      `WITH inc AS (INSERT INTO "Incident" (id, title, severity, status, components, "startedAt", "resolvedAt", "updatedAt") VALUES ($1, 'E2E test incident', 'major', 'resolved', ARRAY['rpc'], now() - interval '2 hours', now(), now()) RETURNING id)
       INSERT INTO "IncidentUpdate" (id, "incidentId", status, message) SELECT $2, inc.id, 'investigating', 'Looking into RPC errors.' FROM inc UNION ALL SELECT $3, inc.id, 'resolved', 'Recovered.' FROM inc`,
      [id, `${id}_u1`, `${id}_u2`],
    );
    try {
      await page.setViewportSize({ width: 360, height: 780 });
      const card = page.getByTestId("incident").filter({ hasText: "E2E test incident" });
      // The public list is cached for 30 s and an earlier test may have just filled that cache: reload until it refreshes.
      await expect(async () => {
        await page.goto("/fa/security");
        await expect(page.getByRole("heading", { level: 1, name: "مرکز امنیت" })).toBeVisible();
        await expect(card).toBeVisible({ timeout: 3_000 });
        await expect(card).toContainText("Looking into RPC errors.", { timeout: 1_000 });
      }).toPass({ timeout: 45_000, intervals: [2_000, 5_000] });
      await expect(card).toContainText("حل شد");
      await expect(card).toContainText("Looking into RPC errors.");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    } finally {
      await sql('DELETE FROM "Incident" WHERE id = $1', [id]);
    }
  });
});
