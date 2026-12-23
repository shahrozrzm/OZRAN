import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" }); // requests the service worker makes would pass the block below

/** Opens a page and blocks every script its HTML does not name: the files loaded after the page. Returns their number. */
async function openWithoutLateFiles(page: Page, path: string) {
  let html = "", blocked = 0;
  await page.route("**/_next/static/**/*.js*", async (r) => {
    const file = decodeURIComponent(new URL(r.request().url()).pathname.split("/").pop()!);
    if (html.includes(file) || html.includes(encodeURIComponent(file))) return r.continue();
    blocked++;
    return r.abort();
  });
  await page.route((u) => u.pathname === path, async (r) => { const res = await r.fetch(); html = await res.text(); await r.fulfill({ response: res }); });
  await page.goto(path);
  await expect.poll(() => blocked).toBeGreaterThan(0);
  return () => blocked;
}

test("the home page stays when its decorations cannot be downloaded", async ({ page }) => {
  await openWithoutLateFiles(page, "/en");
  await page.waitForTimeout(2000);
  await expect(page.getByTestId("connect-wallet").first()).toBeVisible();
  await expect(page.getByText(/temporarily unavailable/i)).toHaveCount(0);
});

test("the trade page stays when the chart cannot be downloaded, and says so", async ({ page }) => {
  await openWithoutLateFiles(page, "/en/app/trade");
  await expect(page.getByText(/network error/i).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText(/temporarily unavailable/i)).toHaveCount(0);
});
