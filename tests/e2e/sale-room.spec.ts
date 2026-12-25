import { expect, test } from "@playwright/test";
import nacl from "tweetnacl";
import bs58 from "bs58";

test("launchpad shows the live hero and links to sale verification", async ({ page }) => {
  await page.goto("/app/launchpad");
  await expect(page.getByTestId("launchpad-hero")).toContainText("The launchpad that proves itself, live");
  await page.getByTestId("launchpad-hero").getByRole("link", { name: "Verify a sale" }).click();
  await expect(page).toHaveURL(/\/app\/launchpad\/verify/);
  await expect(page.getByTestId("verify-submit")).toBeDisabled();
});

test("verify page opens the live room and Integrity Passport of an on-chain sale", async ({ page }) => {
  test.setTimeout(120_000);
  const res = await page.request.get("/api/launchpad/sales?network=devnet");
  expect(res.status()).toBe(200);
  const sales: { sale: string }[] = (await res.json()).data.items;
  await page.goto("/app/launchpad/verify");
  if (!sales.length) { await expect(page.getByText("No OZRAN sales on this network yet.")).toBeVisible(); return; }
  await expect(page.getByTestId("all-sales")).toBeVisible();
  // The first answer can take over 10 s on a development server (it builds the route, then reads the chain), so it is asked
  // for here and not within the time the page gets (TEST-3).
  // The public Devnet service may refuse GitHub's shared addresses for a while: only that answer is asked for again.
  const ask = () => page.request.get(`/api/launchpad/passport?network=devnet&sale=${sales[0].sale}`, { timeout: 40_000 });
  let first = await ask();
  for (let i = 0; i < 3 && first.status() === 502 && (await first.text()).includes("RPC_RATE_LIMITED"); i++) { await page.waitForTimeout(10_000); first = await ask(); }
  expect(first.status(), await first.text()).toBe(200);
  await page.getByTestId("verify-input").fill(sales[0].sale);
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

test("a sale card opens its sale with one click and keeps its own copy button (no nested controls)", async ({ page }) => {
  // The list, passport and activity are answered in the test with a made-up sale, so this checks the card itself without
  // any Devnet reads (the on-chain flow is the test above). The address is a fresh random key, not a real sale.
  const sale = bs58.encode(nacl.sign.keyPair().publicKey);
  const row = { sale, tokenMint: bs58.encode(nacl.sign.keyPair().publicKey), phase: "live", totalRaised: "1000000000", hardCap: "10000000000",
    softCap: "2000000000", contributors: 3, grade: "A", score: 90 };
  await page.route("**/api/launchpad/sales?*", (r) => r.fulfill({ json: { ok: true, data: { items: [row] } } }));
  await page.route("**/api/launchpad/passport?*", (r) => r.fulfill({ status: 404, json: { ok: false, error: { code: "NOT_FOUND", message: "OZRAN sale not found" } } }));
  await page.route("**/api/launchpad/activity?*", (r) => r.fulfill({ json: { ok: true, data: { items: [] } } }));
  await page.goto("/app/launchpad/verify");
  const list = page.getByTestId("all-sales");
  const card = list.getByRole("button", { name: `Open sale ${sale.slice(0, 5)}…${sale.slice(-5)}` });
  await expect(card).toHaveAttribute("aria-pressed", "false");
  await expect(list.getByRole("button", { name: "Copy" })).toBeVisible();
  expect(await list.locator("button button, a button, button a").count()).toBe(0);
  await card.click();
  await expect(page).toHaveURL(new RegExp(`sale=${sale}`));
  await expect(card).toHaveAttribute("aria-pressed", "true");
});

test("passport API rejects a bad address and 404s for a non-sale account", async ({ request }) => {
  expect((await request.get("/api/launchpad/passport?sale=nope")).status()).toBe(400);
  // 404 for an account that is not a sale; 502 only when the public Devnet RPC rate-limits the CI runner.
  expect([404, 502]).toContain((await request.get("/api/launchpad/passport?network=devnet&sale=11111111111111111111111111111111")).status());
});
