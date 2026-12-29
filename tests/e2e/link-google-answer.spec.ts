import { expect, test } from "@playwright/test";

/** BUG-112: the refusal of "Link Google" went to an address the settings page did not read, so the button seemed to do nothing. */
test("the settings page shows the answer of linking Google, once", async ({ page }) => {
  await page.goto("/app/settings?tab=account&error=google_in_use");
  await expect(page.getByText("already belongs to another OZRAN account")).toBeVisible();
  await expect(page).toHaveURL(/\/app\/settings\?tab=account$/);
  await page.goto("/app/settings?tab=account&error=%3Cb%3Ex");
  await expect(page.getByText("Sign-in failed. Please try again.")).toBeVisible();
});

test("security.txt is served as text", async ({ request }) => {
  const r = await request.get("/.well-known/security.txt");
  expect(r.status()).toBe(200);
  expect(r.headers()["content-type"]).toContain("text/plain");
  expect(await r.text()).toContain("Contact: https://ozran.ir/contact");
});
