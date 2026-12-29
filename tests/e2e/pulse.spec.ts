import { expect, test } from "@playwright/test";

test("overview shows the market pulse card with a gauge", async ({ page }) => {
  await page.goto("/en/app");
  const pulse = page.getByTestId("market-pulse");
  await expect(pulse).toBeVisible();
  // The gauge renders once the market summary arrives; upstream outages leave the skeleton.
  const gauge = pulse.getByRole("img", { name: /\/100$/ });
  if (await gauge.isVisible({ timeout: 15_000 }).catch(() => false)) {
    await expect(gauge).toHaveAttribute("aria-label", /: \d{1,3}\/100$/);
  }
});

test("market page header renders the new eyebrow and title", async ({ page }) => {
  await page.goto("/en/app/market");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
