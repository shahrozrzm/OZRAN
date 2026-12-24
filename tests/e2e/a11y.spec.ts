import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { signIn, sql } from "./helpers";

/**
 * Automated WCAG 2.2 A/AA checks with axe-core on the main public and app pages, in left-to-right and
 * right-to-left locales. Automated rules catch only part of WCAG; manual checks are listed in docs/ACCESSIBILITY.md.
 */
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const PAGES = ["/", "/about", "/docs", "/docs/trading", "/roadmap", "/security", "/fees", "/faq", "/status", "/transparency", "/ozran", "/community", "/contact", "/legal/terms",
  "/fr", "/fa", "/fa/roadmap", "/fa/ozran", "/ar/security", "/ru/fees", "/zh/faq", "/es/about", "/app/market", "/app/launchpad", "/app/launchpad/curves", "/app/trade",
  "/app/tokens/create", "/app/simulator", "/app/scanner/token", "/app/scanner/wallet", "/app/launchpad/liquidity", "/app/launchpad/unlocks",
  "/app/launchpad/verify", "/app/trust", "/app/governance", "/app/analytics", "/app/trade/copy", "/app/trade/limit", "/app/trade/dca"];
/** Pages that need a signed-in account (a fresh throwaway wallet, so they show their empty states). */
const SIGNED_IN = ["/app", "/app/portfolio", "/app/transactions", "/app/creator", "/app/settings", "/app/profile", "/app/notifications",
  "/app/support", "/app/receipts", "/app/referrals", "/app/developer", "/app/watchlists", "/app/vaults", "/app/tokens", "/app/launchpad/mine",
  "/app/launchpad/locks", "/app/trade/history", "/fa/app/transactions", "/ar/app/settings", "/app/settings?tab=appearance"];

async function seriousViolations(page: Page, path: string, signedIn = false) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle").catch(() => {});
  // A fresh sign-in leaves one unread notification. Wait for the bell's badge, so the scan does not depend on whether the
  // unread count has arrived yet (the badge's text is part of what axe checks against the bell's name).
  if (signedIn) await page.getByTestId("bell-badge").waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
  await page.addScriptTag({ content: axeSource });
  return page.evaluate(async () => {
    const w = window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } };
    const r = await w.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }, resultTypes: ["violations"] });
    return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  });
}

test.describe("accessibility (axe, WCAG 2.2 AA rules)", () => {
  // bypassCSP only lets this test inject the axe script (Firefox applies the site's report-only Trusted Types policy to
  // injected code). The site's CSP is unchanged and is covered by its own tests.
  test.use({ reducedMotion: "reduce", bypassCSP: true });
  for (const path of PAGES) {
    test(`${path} has no serious or critical violations`, async ({ page }) => {
      expect(await seriousViolations(page, path)).toEqual([]);
    });
  }
  for (const path of SIGNED_IN) {
    test(`${path} (signed in) has no serious or critical violations`, async ({ page, request, context, baseURL }) => {
      await signIn(request, context, baseURL!);
      expect(await seriousViolations(page, path, true)).toEqual([]);
    });
  }

  test("the notification bell's name contains the count its badge shows, in the page's own digits", async ({ page, request, context, baseURL }) => {
    test.setTimeout(150_000);
    const { address } = await signIn(request, context, baseURL!);
    const bell = page.getByTestId("bell-badge").locator("xpath=..");
    // Sign-in leaves 1 unread notification; adding 2, 9 and 100 gives 3, 12 and 112 (shown as 99+). English comes first, from
    // the unprefixed default path: going back to it from a Persian page depends on the browser keeping the redirect's cookie.
    // Not exactly 3: tests running at the same time publish announcements, which reach every user, this one too (seen: "4").
    const steps: [number, string, RegExp][] = [[2, "/app", /^[3-9]$/], [9, "/fa/app", /^[۰-۹]+$/], [100, "/ar/app", /\+$/]];
    for (const [extra, path, shown] of steps) {
      await sql(`INSERT INTO "Notification"(id, "userId", type, title, body) SELECT 'a11y-' || gen_random_uuid(), w."userId", 'ACCOUNT_UPDATE', 'Test', 'Test'
        FROM "Wallet" w, generate_series(1, $2::int) WHERE w.address = $1`, [address, extra]);
      await page.goto(path, { waitUntil: "domcontentloaded" });
      const badge = page.getByTestId("bell-badge");
      // The development server (WebKit in CI) is slow while other tests run: this test took up to 36 s for its three pages.
      await expect(badge).toHaveText(shown, { timeout: 40_000 });
      expect(await bell.getAttribute("aria-label")).toContain(await badge.innerText());
      await page.addScriptTag({ content: axeSource });
      const found = await bell.evaluate(async (el) => {
        const w = window as unknown as { axe: { run: (c: Element, o: object) => Promise<{ violations: { id: string }[] }> } };
        return (await w.axe.run(el, { runOnly: { type: "rule", values: ["label-content-name-mismatch"] }, resultTypes: ["violations"] })).violations.map((v) => v.id);
      });
      expect(found).toEqual([]);
    }
  });
});
