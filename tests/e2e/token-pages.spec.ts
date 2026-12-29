import { expect, test } from "@playwright/test";

// Public token pages: built ahead of time, facts with a date, no verdict (docs/TOKEN_PAGES.md).
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

test("a token page answers the questions from the check and leads to a live scan", async ({ page }) => {
  const api: string[] = [];
  page.on("request", (r) => { if (/\/api\/(scanner|market|trust)/.test(r.url())) api.push(r.url()); });
  await page.goto(`/token/${BONK}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bonk: token check");
  await expect(page).toHaveTitle(/Is Bonk safe\?/);
  await expect(page.getByText("No. The mint authority was given up for good")).toBeVisible();
  await expect(page.getByText("No check can answer that with yes or no")).toBeVisible();
  await expect(page.getByTestId("token-page-date")).toContainText(/Checked on .+ 20\d\d/);
  await expect(page.getByTestId("token-page-address")).toHaveText(BONK);
  await expect(page.getByTestId("fact-mintAuthority")).toBeVisible();
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", new RegExp(`/token/${BONK}$`));
  await expect(page.getByTestId("token-page-live")).toHaveAttribute("href", `/app/scanner/token?address=${BONK}&network=mainnet`);
  expect(api).toEqual([]); // a reader, or a search engine, costs no request to the providers
});

test("a dollar token says who can still make and freeze it", async ({ page }) => {
  await page.goto(`/token/${USDC}`);
  await expect(page.getByText("Yes. The mint authority is still active")).toBeVisible();
  await expect(page.getByText("Yes. The freeze authority is active")).toBeVisible();
  await expect(page.getByText("So you depend on the issuer")).toBeVisible();
});

test("the list leads to every page, and the footer to the list", async ({ page }) => {
  await page.goto("/fa/token");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("بررسی توکن‌ها");
  expect(await page.getByTestId("token-page-link").count()).toBeGreaterThan(50);
  await expect(page.locator("footer").getByRole("link", { name: "بررسی توکن‌ها" })).toHaveAttribute("href", "/fa/token");
  await page.getByTestId("token-page-link").filter({ hasText: "dogwifhat" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("dogwifhat ($WIF)");
});

test("any other address is not found and starts no scan", async ({ request }) => {
  expect((await request.get("/token/11111111111111111111111111111111")).status()).toBe(404);
  expect((await request.get("/fa/token/hello")).status()).toBe(404);
});

for (const [locale, width] of [["en", 360], ["fa", 360], ["ru", 390], ["ar", 1280], ["fr", 1280]] as const) {
  test(`fits the screen in ${locale} at ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && /MISSING_MESSAGE|hydrat/i.test(m.text())) errors.push(m.text()); });
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["", `/2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo`]) {
      await page.goto(`${locale === "en" ? "" : `/${locale}`}/token${path}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
    expect(errors).toEqual([]);
  });
}
