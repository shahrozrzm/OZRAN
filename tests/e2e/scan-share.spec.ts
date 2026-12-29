import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const scan = {
  network: "mainnet", mint: MINT, program: "SPL_TOKEN", decimals: 5, supply: "8799416400507856887", mintAuthority: null, freezeAuthority: MINT,
  metadata: { source: "metaplex", name: "Bonk", symbol: "Bonk", uri: "", isMutable: true, updateAuthority: MINT }, extensions: [], creation: null, holders: [],
  top10Percent: 40.46, market: null, pairs: [], limitations: [], summary: { warnings: 1, cautions: 2, unknowns: 0 }, scannedAt: "2026-12-28T12:00:00.000Z",
  indicators: [
    { key: "mintAuthority", level: "ok", value: null }, { key: "freezeAuthority", level: "warning", value: MINT },
    { key: "metadataMutable", level: "caution", value: MINT }, { key: "concentration", level: "caution", value: 40.46 }, { key: "liquidity", level: "ok", value: 5476646 },
  ],
};

async function openShare(page: Page, locale: string) {
  await page.route(`**/api/scanner/token/${MINT}?*`, (r) => r.fulfill({ json: { ok: true, data: scan } }));
  await page.goto(`/${locale}/app/scanner/token?address=${MINT}&network=mainnet`);
  await page.getByTestId("scan-share").click();
  await expect(page.getByTestId("scan-share-save")).toBeEnabled();
}

test("a scan can be passed on to Telegram and X, copied, and saved as a picture", async ({ page, context, browserName }) => {
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => { Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true }); });
  await openShare(page, "en");
  const url = `https://ozran.ir/en/app/scanner/token?address=${MINT}&network=mainnet`;
  for (const [id, host] of [["telegram", "t.me"], ["x", "x.com"]]) {
    const link = new URL((await page.getByTestId(`scan-share-${id}`).getAttribute("href"))!);
    expect(link.host).toBe(host);
    expect(link.searchParams.get("url")).toBe(url);
    expect(link.searchParams.get("text")).toContain("Token check: Bonk (DezX…B263)");
    expect(link.searchParams.get("text")).toContain("• Mint authority: Revoked\n• Freeze authority: Active");
  }
  await expect(page.getByTestId("scan-share-sheet")).toHaveCount(0);
  await page.getByTestId("scan-share-copy").click();
  await expect(page.getByTestId("scan-share-copy")).toContainText("Copied");
  if (browserName === "chromium") expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(url);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByTestId("scan-share-save").click()]);
  const png = readFileSync(await file.path());
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 675]);
});

test("on a phone the share sheet gets picture and text together", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    Object.defineProperty(navigator, "share", { value: async (d: ShareData) => { (window as unknown as { sent: unknown }).sent = { text: d.text, type: d.files?.[0].type, size: d.files?.[0].size }; }, configurable: true });
  });
  await openShare(page, "fa");
  await page.getByTestId("scan-share-sheet").click();
  const sent = await page.evaluate(() => (window as unknown as { sent: { text: string; type: string; size: number } }).sent);
  expect(sent.type).toBe("image/png");
  expect(sent.size).toBeGreaterThan(20_000);
  expect(sent.text).toContain(`https://ozran.ir/fa/app/scanner/token?address=${MINT}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
