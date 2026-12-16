import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/**
 * Automated WCAG 2.2 A/AA checks with axe-core on the main public and app pages, in left-to-right and
 * right-to-left locales. Automated rules catch only part of WCAG; manual checks are listed in docs/ACCESSIBILITY.md.
 */
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const PAGES = ["/", "/about", "/docs", "/roadmap", "/security", "/fees", "/faq", "/status", "/transparency", "/ozrn", "/contact", "/legal/terms",
  "/fa", "/fa/roadmap", "/ar/security", "/app/market", "/app/launchpad", "/app/launchpad/curves", "/app/trade", "/app/tokens/create", "/app/simulator"];

test.describe("accessibility (axe, WCAG 2.2 AA rules)", () => {
  // bypassCSP only lets this test inject the axe script (Firefox applies the site's report-only Trusted Types policy to
  // injected code). The site's CSP is unchanged and is covered by its own tests.
  test.use({ reducedMotion: "reduce", bypassCSP: true });
  for (const path of PAGES) {
    test(`${path} has no serious or critical violations`, async ({ page }) => {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.addScriptTag({ content: axeSource });
      const violations = await page.evaluate(async () => {
        const w = window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } };
        const r = await w.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }, resultTypes: ["violations"] });
        return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
      });
      expect(violations).toEqual([]);
    });
  }
});
