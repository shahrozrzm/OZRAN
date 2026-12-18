import { expect, test } from "@playwright/test";

test("launchpad shows the live hero and links to sale verification", async ({ page }) => {
  await page.goto("/app/launchpad");
  await expect(page.getByTestId("launchpad-hero")).toContainText("The launchpad that proves itself, live");
  await page.getByTestId("launchpad-hero").getByRole("link", { name: "Verify a sale" }).click();
  await expect(page).toHaveURL(/\/app\/launchpad\/verify/);
  await expect(page.getByTestId("verify-submit")).toBeDisabled();
});

test("verify page opens the live room and Integrity Passport of an on-chain sale", async ({ page }) => {
  const res = await page.request.get("/api/launchpad/sales?network=devnet");
  expect(res.status()).toBe(200);
  const sales: { sale: string }[] = (await res.json()).data.items;
  await page.goto("/app/launchpad/verify");
  if (!sales.length) { await expect(page.getByText("No OZRAN sales on this network yet.")).toBeVisible(); return; }
  await expect(page.getByTestId("all-sales")).toBeVisible();
  // A card opens its sale with one click; its copy button is a separate control, not nested in the card's button.
  // The page starts without ?sale=, so the URL check waits for this click's own navigation to finish.
  const card = page.getByTestId("all-sales").getByRole("button", { name: new RegExp(`^Open sale ${sales[0].sale.slice(0, 5)}`) });
  await expect(page.getByTestId("all-sales").getByRole("button", { name: "Copy" }).first()).toBeVisible();
  await card.click();
  await expect(page).toHaveURL(new RegExp(`sale=${sales[0].sale}`));
  await expect(card).toHaveAttribute("aria-pressed", "true");
  // The address form, again from a page without ?sale=, so its URL check cannot pass before its navigation is done.
  await page.goto("/app/launchpad/verify");
  // The sales list is fetched in the browser, so once it shows, React runs the form (typing earlier is lost in WebKit).
  await expect(page.getByTestId("all-sales")).toBeVisible();
  await page.getByTestId("verify-input").fill(sales[0].sale);
  await expect(page.getByTestId("verify-submit")).toBeEnabled();
  await page.getByTestId("verify-submit").click();
  await expect(page).toHaveURL(new RegExp(`sale=${sales[0].sale}`));
  const passport = page.getByTestId("integrity-passport");
  await expect(passport).toContainText("Integrity Passport");
  await expect(passport.locator('[data-check="program"]')).toHaveAttribute("data-state", "pass");
  await expect(passport).toContainText(/[a-f0-9]{64}/);
  await expect(page.getByTestId("sale-room")).toContainText("Live activity");
  // Persian locale renders the same room.
  await page.goto(`/fa/app/launchpad/verify?network=devnet&sale=${sales[0].sale}`);
  await expect(page.getByTestId("integrity-passport")).toContainText("گذرنامهٔ شفافیت");
});

test("passport API rejects a bad address and 404s for a non-sale account", async ({ request }) => {
  expect((await request.get("/api/launchpad/passport?sale=nope")).status()).toBe(400);
  // 404 for an account that is not a sale; 502 only when the public Devnet RPC rate-limits the CI runner.
  expect([404, 502]).toContain((await request.get("/api/launchpad/passport?network=devnet&sale=11111111111111111111111111111111")).status());
});
