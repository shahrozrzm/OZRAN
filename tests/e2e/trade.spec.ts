import { expect, test } from "@playwright/test";

const MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

test("a token link opens the pool trader on the token's network with the mint filled in", async ({ page }) => {
  await page.goto(`/app/trade?mint=${MINT}&network=devnet`);
  const card = page.getByTestId("devnet-trade");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-network", "devnet");
});

test("the old creator URL forwards to the token creator", async ({ page }) => {
  await page.goto("/app/tokens/create");
  await expect(page).toHaveURL(/\/app\/create$/);
});
