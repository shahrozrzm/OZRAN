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

test.describe("bell", () => {
  test.use({ reducedMotion: "reduce", bypassCSP: true });
  test.describe.configure({ timeout: 90_000 });
  for (let n = 0; n < 8; n++) test(`${n} the notification bell's name contains the count its badge shows, in the page's own digits`, async ({ page, request, context, baseURL }) => {
    const log: string[] = []; const t0 = Date.now(); const at = () => `${Date.now() - t0}ms`;
    const mine = (u: string) => /\/api\/(auth|notifications)|\/app($|\?)/.test(u);
    page.on("request", (r) => { if (mine(r.url())) log.push(`${at()} > ${new URL(r.url()).pathname}`); });
    page.on("response", (r) => { if (mine(r.url()) || r.status() >= 400) log.push(`${at()} < ${new URL(r.url()).pathname} ${r.status()}`); });
    page.on("requestfailed", (r) => log.push(`${at()} FAILED ${new URL(r.url()).pathname} ${r.failure()?.errorText}`));
    page.on("console", (m) => { if (m.type() === "error") log.push(`${at()} console ${m.text().slice(0, 200)}`); });
    page.on("pageerror", (e) => log.push(`${at()} pageerror ${String(e).slice(0, 200)}`));
    page.on("framenavigated", (f) => { if (f === page.mainFrame()) log.push(`${at()} nav ${new URL(f.url()).pathname}`); });
    const { address } = await signIn(request, context, baseURL!);
    const bell = page.getByTestId("bell-badge").locator("xpath=..");
    // Sign-in leaves 1 unread notification; adding 2, 9 and 100 gives 3, 12 and 112 (shown as 99+). English comes first, from
    // the unprefixed default path: going back to it from a Persian page depends on the browser keeping the redirect's cookie.
    const steps: [number, string, RegExp][] = [[2, "/app", /^3$/], [9, "/fa/app", /^[۰-۹]+$/], [100, "/ar/app", /\+$/]];
    for (const [extra, path, shown] of steps) {
      await sql(`INSERT INTO "Notification"(id, "userId", type, title, body) SELECT 'a11y-' || gen_random_uuid(), w."userId", 'ACCOUNT_UPDATE', 'Test', 'Test'
        FROM "Wallet" w, generate_series(1, $2::int) WHERE w.address = $1`, [address, extra]);
      await page.goto(path, { waitUntil: "domcontentloaded" });
      const badge = page.getByTestId("bell-badge");
      await expect(badge).toHaveText(shown).catch(async (e) => {
        console.log(`BELL LOST on ${path}\n  ` + log.join("\n  ") + `\n  text: ${(await page.locator("header").first().innerText().catch(() => "?")).replace(/\s+/g, " ").slice(0, 200)}`);
        await page.waitForTimeout(20_000); console.log("20 s later:", await badge.count(), log.slice(-6).join(" | ")); throw e;
      });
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
