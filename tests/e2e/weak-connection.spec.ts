import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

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

/** From here on, files the page has not loaded yet cannot be downloaded. Returns the switch that ends it. */
async function loseNewFiles(page: Page) {
  // The development server (WebKit in CI) builds a page on its first visit and lays its own error window over ours.
  await page.request.get("/en/app/trade");
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => {
    document.head.append(Object.assign(document.createElement("style"), { textContent: "nextjs-portal { display: none !important }" }));
  }));
  const loaded = new Set<string>();
  let lost = false;
  await page.route("**/_next/static/**", (r) => {
    const url = r.request().url();
    if (!lost) loaded.add(url);
    return !lost || loaded.has(url) ? r.continue() : r.fulfill({ status: 404, body: "Not Found" });
  });
  return { lose: () => { lost = true; }, restore: () => { lost = false; } };
}
const openTrade = (page: Page) => page.evaluate(() => [...document.querySelectorAll("a")].find((a) => a.pathname.endsWith("/app/trade"))!.click());

test("a page whose files failed once loads itself again (BUG-026)", async ({ page }) => {
  const files = await loseNewFiles(page);
  await page.goto("/en/app");
  await page.waitForLoadState("networkidle");
  files.lose();
  // The connection is back by the time the page is asked for again.
  page.on("request", (r) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) files.restore(); });
  await openTrade(page);
  await expect(page.getByRole("heading", { level: 1, name: "Trade" })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/app\/trade$/);
});

test("when the files stay missing, the error page stays and its button works later (BUG-026)", async ({ page }) => {
  const files = await loseNewFiles(page);
  await page.goto("/en/app");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => sessionStorage.setItem("ozran.reloadedAt", String(Date.now()))); // already tried once
  let loads = 0;
  page.on("request", (r) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads++; });
  files.lose();
  await openTrade(page);
  // The page's own error page, or the site's last one (global-error.tsx) if a file of the frame around it is missing,
  // as on the development server, which cuts the files differently. Both must recover.
  await expect(page.getByRole("heading", { level: 1, name: /something went wrong|temporarily unavailable/i })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(loads).toBe(0);
  files.restore();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trade" })).toBeVisible({ timeout: 15_000 });
});

test("a lost request does not make a signed-in person look signed out (BUG-030)", async ({ page, request, context, baseURL }) => {
  await signIn(request, context, baseURL!);
  let asked = 0;
  await page.route("**/api/auth/session", (r) => (++asked === 1 ? r.abort() : r.continue()));
  await page.goto("/en/app/notifications");
  await expect(page.getByTestId("bell-badge")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByTestId("auth-gate")).toHaveCount(0);
  expect(asked).toBeGreaterThan(1);
});

test("without any answer the page asks to sign in instead of loading forever (BUG-030)", async ({ page }) => {
  await page.route("**/api/auth/session", (r) => r.abort());
  await page.goto("/en/app/notifications");
  await expect(page.getByTestId("auth-gate")).toBeVisible({ timeout: 40_000 });
});

test("a token form filled before the page's scripts run keeps what was typed, also over an older draft (UX-1)", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ozran.tokenDraft", JSON.stringify({ name: "Old name", supply: "777" })));
  // Scripts wait until both fields are filled; style sheets come at once, because the page is not shown without them.
  let go = () => {};
  const held = new Promise<void>((r) => { go = r; });
  await page.route("**/_next/static/**/*.js*", async (r) => { await held; await r.continue(); });
  await page.goto("/en/app/create", { waitUntil: "commit" });
  for (const [id, text] of [["#tk-name", "Typed early"], ["#tk-symbol", "early"]]) {
    const field = page.locator(id);
    await field.waitFor({ state: "attached" });
    await field.evaluate((el: HTMLInputElement, v) => { el.value = v; }, text); // a development server hides the page until its scripts run, so no fill()
  }
  await expect(page.locator("#tk-symbol")).toHaveValue("early"); // nothing of the page's own code has run
  go();
  await expect(page.locator("#tk-symbol")).toHaveValue("EARLY"); // the page's own code runs now
  await expect(page.locator("#tk-name")).toHaveValue("Typed early");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("#tk-supply")).toHaveValue("777"); // the rest of the draft is still there
});
