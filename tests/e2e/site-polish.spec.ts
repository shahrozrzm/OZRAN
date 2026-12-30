import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { RELEASES } from "../../src/lib/roadmap";

// Findings of the guest test round of 2026-12-29 (BUG-151 and following). Nobody signs in here.
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const WSOL = "So11111111111111111111111111111111111111112";

test("the roadmap links only to commits of the public history", async ({ page }) => {
  await page.goto("/roadmap");
  const list = page.getByTestId("roadmap-releases");
  await expect(list.locator("li")).toHaveCount(RELEASES.length);
  const links = await list.locator("a").evaluateAll((a) => a.map((x) => (x as HTMLAnchorElement).textContent));
  expect(links).toEqual(RELEASES.flatMap((r) => r.commit ?? []));
  expect(links.length).toBeGreaterThan(3);
});

test("every page has a title of its own", async ({ page, request }) => {
  for (const [path, title] of [["/app/notifications", "Notifications · OZRAN"], ["/app/profile", "Profile · OZRAN"], [`/app/market/${BONK}`, "Bonk · OZRAN"], ["/fa/app/profile", "پروفایل · OZRAN"]] as const) {
    await page.goto(path);
    await expect(page, path).toHaveTitle(title);
  }
  expect((await request.get("/no-such-page")).status()).toBe(404);
  await page.context().clearCookies(); // the Persian page before this one is remembered
  await page.goto("/no-such-page");
  await expect(page).toHaveTitle("Page not found · OZRAN");
});

test("search engines get a description per page, the site's name and an icon", async ({ page, request }) => {
  const seen = new Set<string>();
  for (const p of ["/", "/faq", "/contact", "/status"]) {
    await page.goto(p);
    seen.add((await page.locator('meta[name="description"]').getAttribute("content"))!);
  }
  expect(seen.size).toBe(4);
  await page.goto("/fa");
  expect((await page.locator('script[type="application/ld+json"]').allTextContents()).map((x) => JSON.parse(x)["@type"])).toContain("WebSite");
  const icon = await request.get("/favicon.ico");
  expect(icon.status()).toBe(200);
  expect((await icon.body()).subarray(0, 4)).toEqual(Buffer.from([0, 0, 1, 0]));
});

test("a shared token page shows a picture of its own", async ({ page, request }) => {
  await page.goto(`/fr/token/${BONK}`);
  const src = (await page.locator('meta[property="og:image"]').getAttribute("content"))!;
  expect(src).toMatch(new RegExp(`/og/token/${BONK}\\.jpg$`));
  const r = await request.get(new URL(src).pathname);
  expect(r.status()).toBe(200);
  expect(r.headers()["content-type"]).toBe("image/jpeg");
});

test("the token list can be searched by name, symbol or address", async ({ page }) => {
  await page.goto("/token");
  const box = page.getByTestId("token-page-search");
  const links = page.getByTestId("token-page-link");
  // The page is built ahead: typing counts once its script runs.
  await expect(async () => { await box.fill(""); await box.fill("$wif"); await expect(links).toHaveCount(1, { timeout: 500 }); }).toPass();
  await expect(links).toContainText("dogwifhat");
  await box.fill(BONK);
  await expect(links).toHaveCount(1);
  await box.fill("no such token");
  await expect(page.getByTestId("token-page-none")).toContainText("Paste its address");
  await box.fill(`https://solscan.io/token/${WSOL}`);
  await expect(page.getByTestId("token-page-none").getByRole("link")).toHaveAttribute("href", `/app/scanner/token?address=${WSOL}&network=mainnet`);
  await box.fill("");
  expect(await links.count()).toBeGreaterThan(50);
});

test("a search with signs of code finds nothing or something, but is no error", async ({ request }) => {
  for (const q of [`'"<script>`, "\u0000<>", "bonk'"]) {
    const r = await request.get(`/api/market/search?q=${encodeURIComponent(q)}`);
    expect(r.status(), q).toBe(200);
    expect((await r.json()).ok).toBe(true);
  }
});

test("the search icon never lies on a pasted address, whichever way the page reads", async ({ page }) => {
  for (const path of ["/app/scanner/token", "/fa/app/scanner/token", "/ar/app/scanner/wallet", "/fa", "/fa/token"]) {
    await page.goto(path);
    const box = page.locator("main form input:visible, main [role=search] input").first();
    await box.fill(BONK);
    const room = await box.evaluate((e) => {
      const s = getComputedStyle(e), i = e.parentElement!.querySelector("svg")!.getBoundingClientRect(), r = e.getBoundingClientRect();
      return i.left - r.left < r.width / 2 ? parseFloat(s.paddingLeft) - (i.right - r.left) : parseFloat(s.paddingRight) - (r.right - i.left);
    });
    expect(room, path).toBeGreaterThanOrEqual(0);
  }
});

test("an emptied number in the simulator says so in the reader's language", async ({ page }) => {
  const missing: string[] = [];
  page.on("console", (m) => { if (/MISSING_MESSAGE/.test(m.text())) missing.push(m.text()); });
  await page.goto("/fr/app/simulator");
  const field = page.getByTestId("sim-buyers");
  await expect(async () => { await field.fill("5"); await field.fill(""); await expect(page.getByTestId("sim-error-number")).toBeVisible({ timeout: 500 }); }).toPass();
  await expect(page.getByTestId("sim-error-number")).not.toContainText("launchSim");
  expect(missing).toEqual([]);
});

test("the steps of the token form stay inside a very narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const l of ["ru", "fr", "es"]) {
    await page.goto(`/${l}/app/create`);
    await expect(page.locator("nav ol")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), l).toBeLessThanOrEqual(0);
  }
});

test.describe("landmarks", () => {
  test.use({ bypassCSP: true }); // only to put axe into the page
  for (const path of ["/app/market", "/auth", "/app/create"]) {
    test(`everything on ${path} belongs to a named part of the page`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("main")).toBeVisible();
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.addScriptTag({ content: axeSource });
      const found = await page.evaluate(async () => {
        const w = window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } };
        const r = await w.axe.run(document, { runOnly: { type: "rule", values: ["region", "landmark-one-main", "landmark-unique", "empty-table-header"] } });
        return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).join(" | ")}`);
      });
      expect(found).toEqual([]);
    });
  }
});
