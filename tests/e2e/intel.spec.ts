import { expect, test } from "@playwright/test";
import { sql } from "./helpers";

test("community polls page lists polls with tallies (public)", async ({ page }) => {
  const id = `e2e_poll_${Date.now()}`;
  await sql(`INSERT INTO "GovProposal" (id, title, description, options, "startsAt", "endsAt") VALUES ($1, 'E2E poll question', 'Context for the poll', ARRAY['Yes','No'], now() - interval '1 hour', now() + interval '1 day')`, [id]);
  try {
    await page.goto("/app/governance");
    const poll = page.getByTestId("poll").filter({ hasText: "E2E poll question" });
    await expect(poll).toContainText("Open");
    await expect(poll).toContainText("Sign in to vote.");
    await page.goto("/fa/app/governance");
    await expect(page.getByTestId("poll").filter({ hasText: "E2E poll question" })).toContainText("باز");
  } finally {
    await sql(`DELETE FROM "GovProposal" WHERE id = $1`, [id]);
  }
});

test("unlock tracker renders from on-chain sales (or the empty state)", async ({ page }) => {
  const res = await page.request.get("/api/launchpad/unlocks");
  expect(res.status()).toBe(200);
  const body = await res.json();
  await page.goto("/app/launchpad/unlocks");
  await expect(page.getByTestId("unlocks")).toBeVisible();
  if (!body.data.items.length) await expect(page.getByText("No on-chain sales yet")).toBeVisible();
});
