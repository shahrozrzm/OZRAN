import { expect, test } from "@playwright/test";

/** Guest checks for how pages read (BUG-087, BUG-088, BUG-089). Nobody signs in here. */
test("settings show a sign-in card, not an empty page, to a guest", async ({ page }) => {
  await page.goto("/app/settings");
  await expect(page.getByTestId("auth-gate")).toBeVisible();
  await page.goto("/app/settings?tab=appearance");
  await expect(page.getByTestId("auth-gate")).toHaveCount(0);
});

test("on a phone a card's description sits under its title", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/trust");
  const card = page.getByTestId("trust-rules");
  await expect(card).toBeVisible();
  // Both read in one step: the card is still sliding in when the page opens.
  const { title, text } = await card.evaluate((el) => ({ title: el.querySelector("h3")!.getBoundingClientRect().toJSON(), text: el.querySelector("h3 + p")!.getBoundingClientRect().toJSON() }));
  expect(text.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
  expect(title.height).toBeLessThan(60);
});

test("on a phone the fees are a list that uses the whole width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/fees");
  const row = (await page.locator("tbody tr").first().boundingBox())!;
  const text = (await page.locator("tbody tr").first().locator("td").first().boundingBox())!;
  expect(text.width).toBeGreaterThan(row.width * 0.8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("the sign-in page keeps the motto's full stops at the end in a right-to-left language", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/fa/auth");
  await expect(page.locator("h2").filter({ hasText: "BUILD." })).toHaveAttribute("dir", "ltr");
  await expect(page.getByText("No empty promises")).toHaveCount(0);
});
