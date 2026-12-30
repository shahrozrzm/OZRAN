import { expect, test } from "@playwright/test";

/** BUG-067: an amount typed on a Persian or French keyboard. No sign-in needed: the simulator uses the same field. */
test("0,5 and ۰٫۵ are one half, in the field and in the result", async ({ page }) => {
  await page.goto("/en/app/create");
  await page.locator("#tk-name").fill("Some Name");
  await page.locator("#tk-symbol").fill("SOME");
  await page.getByRole("button", { name: "Continue" }).click();
  const supply = page.locator("#tk-supply");
  await expect(supply).toBeVisible();
  for (const [keys, want] of [["1500,5", "1500.5"], ["۱۵۰۰٫۵", "1500.5"], ["١٢", "12"]]) {
    await supply.fill("");
    await supply.pressSequentially(keys);
    await expect(supply).toHaveValue(want);
  }
  await supply.fill("1,000,000"); // pasted
  await expect(supply).toHaveValue("1000000");
  // A change in the middle keeps the cursor where it is.
  await supply.press("ArrowLeft"); await supply.press("ArrowLeft");
  await supply.pressSequentially("۷۸");
  await expect(supply).toHaveValue("100007800");
});

test("the site works in a browser that blocks storage (BUG-069)", async ({ page }) => {
  const errors: string[] = [];
  // Safari's engine reports each request that was still under way when the page is left as an error of this form.
  const leftBehind = /^\/localhost:\d+\/\S+ due to access control checks\.$/;
  page.on("pageerror", (e) => { if (!leftBehind.test(e.message)) errors.push(e.message); });
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("The operation is insecure.", "SecurityError"); } }));
  for (const [path, seen] of [["/en/app/create", "#tk-name"], ["/en/app/market", "[data-testid=connect-wallet]"], ["/en/app/copy-trade", "h1"], ["/en/app/launchpad/curves/new", "h1"], ["/en", "h1"]]) {
    const r = await page.goto(path);
    if (r?.status() === 404) continue;
    await expect(page.locator(seen).first(), path).toBeVisible();
  }
  expect(errors).toEqual([]);
});
