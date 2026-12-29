import { expect, test } from "@playwright/test";

// BUG-142: the font of the language must stand before Inter and its Arial fallback, in text and in headings.
for (const [locale, font] of [["fa", "Estedad"], ["ar", "IBM Plex Sans Arabic"]] as const) {
  test(`${locale} is shown in ${font}`, async ({ page }) => {
    await page.goto(`/${locale}`);
    const lists = await page.evaluate(() => [document.body, document.querySelector("h1")!].map((e) => getComputedStyle(e).fontFamily));
    for (const l of lists) expect(l.replace(/"/g, "").startsWith(`${font},`), l).toBe(true);
    expect(await page.evaluate((f) => document.fonts.load(`16px "${f}"`, "\u0633\u0644\u0627\u0645").then((x) => x.length), font)).toBeGreaterThan(0);
  });
}
