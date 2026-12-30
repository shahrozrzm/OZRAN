import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// BUG-159: headings that skipped a level, and a table on a phone that a keyboard could not scroll. As a guest, on a phone.
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
test.use({ reducedMotion: "reduce", bypassCSP: true, viewport: { width: 390, height: 844 } });
for (const path of ["/", "/security", "/roadmap", "/token", "/app", "/app/analytics", "/app/market", "/app/launchpad/locks", "/app/scanner/token", "/app/simulator", "/app/trust", "/app/vaults", "/fa/app"]) {
  test(`${path}: headings in order and nothing serious (guest, phone)`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.addScriptTag({ content: axeSource });
    const found = await page.evaluate(async () => {
      const w = window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } };
      const r = await w.axe.run(document, { resultTypes: ["violations"] });
      return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical" || v.id === "heading-order").map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
    });
    expect(found).toEqual([]);
  });
}
