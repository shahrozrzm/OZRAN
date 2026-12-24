import { expect, test } from "@playwright/test";

test.describe("public site", () => {
  test("landing page renders brand, tagline and official socials", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(/No empty promises/i).first()).toBeVisible();
    await expect(page.locator('a[href="https://x.com/THEOZRAN"]').first()).toBeAttached();
    await expect(page.locator('a[href="https://t.me/OZRANOfficial"]').first()).toBeAttached();
  });

  for (const path of ["/about", "/docs", "/docs/token-creator", "/roadmap", "/faq", "/contact", "/fees", "/status", "/legal/terms", "/legal/privacy", "/legal/risk", "/legal/launchpad", "/legal/acceptable-use", "/legal/cookies"]) {
    test(`${path} renders a heading`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBeLessThan(400);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    });
  }

  test("official X and Telegram links are reachable from the site header and the app", async ({ page, isMobile }) => {
    const check = async () => {
      const x = page.getByTestId("social-x").filter({ visible: true }).first();
      const tg = page.getByTestId("social-telegram").filter({ visible: true }).first();
      await expect(x).toHaveAttribute("href", "https://x.com/THEOZRAN");
      await expect(tg).toHaveAttribute("href", "https://t.me/OZRANOfficial");
      await expect(x).toHaveAttribute("target", "_blank");
      await expect(x).toHaveAttribute("rel", /noopener/);
    };
    await page.goto("/about");
    if (isMobile) await page.getByRole("button", { name: /menu/i }).click();
    await check();
    await page.goto("/app");
    if (isMobile) await page.getByTestId("mobile-menu").click();
    await check();
    const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent()) ?? "{}");
    expect(ld.sameAs).toEqual(["https://x.com/THEOZRAN", "https://t.me/OZRANOfficial"]);
  });

  test("Arabic is right-to-left", async ({ page }) => {
    await page.goto("/ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  });

  test("Persian is right-to-left and Russian left-to-right", async ({ page }) => {
    await page.goto("/fa");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "fa");
    await page.goto("/ru");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  });

  test("French works across the site: language, alternates, app pages, legal texts and server errors", async ({ page, request }) => {
    await page.goto("/fr");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.locator('link[rel="alternate"][hreflang="fr"]')).toHaveAttribute("href", /\/fr$/);
    await page.goto("/fr/app/settings");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await page.goto("/fr/legal/terms");
    await expect(page.locator("h1")).toHaveText("Conditions d’utilisation");
    await expect(page.getByText("c’est la version anglaise qui s’applique")).toBeVisible();
    expect(await (await request.get("/sitemap.xml")).text()).toContain("/fr/ozran");
  });

  test("the first text of the home and sign-in pages does not wait for JavaScript", async ({ request }) => {
    for (const u of ["/", "/fa", "/auth"]) {
      const html = await (await request.get(u)).text();
      const h1 = html.indexOf("<h1");
      expect(h1, u).toBeGreaterThan(0);
      // An inline opacity:0 is an entrance animation that only a script can finish: the text is invisible until then.
      expect(html.slice(h1 - 400, html.indexOf("</h1>") + 400), u).not.toContain("opacity:0");
    }
  });

  test("the sign-in page fits a small phone in every language", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    for (const l of ["en", "ru", "fr", "es", "fa"]) {
      await page.goto(l === "en" ? "/auth" : `/${l}/auth`);
      await expect(page.getByTestId("auth-connect-wallet")).toBeVisible();
      // The logo's colours must not come from a copy that is hidden on phones: the browser then paints nothing.
      expect(await page.evaluate(() => {
        const svg = [...document.querySelectorAll('a[href] svg[viewBox="0 0 64 64"]')].find((s) => s.checkVisibility())!;
        const id = svg.querySelector("path[fill^='url']")!.getAttribute("fill")!.slice(5, -1);
        return document.getElementById(id)!.closest("svg") === svg;
      }), l).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - 360), l).toBeLessThanOrEqual(0);
    }
  });

  test("legal texts are translated, right-to-left in Persian, and say the English version applies", async ({ page }) => {
    await page.goto("/fa/legal/terms");
    await expect(page.locator("h1")).toHaveText("شرایط استفاده از خدمات");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByText("نسخهٔ انگلیسی ملاک است")).toBeVisible();
    await page.goto("/ru/legal/risk");
    await expect(page.getByRole("heading", { name: "Автоматические покупки" })).toBeVisible();
  });

  test("landing shows verifiable trust signals from the live chain", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("trust-strip")).toContainText("Jupiter");
    const verify = page.getByTestId("verify-section");
    await verify.scrollIntoViewIfNeeded();
    await expect(verify.locator('a[href^="https://explorer.solana.com/address/"]').first()).toBeAttached();
    const net = page.getByTestId("live-network");
    await net.scrollIntoViewIfNeeded();
    // Read from mainnet through OZRAN's API; if the RPC is unreachable the card says so instead of inventing numbers.
    await expect(net.getByTestId("network-read-at").or(net.getByText(/Unreachable/)).first()).toBeVisible({ timeout: 30_000 });
  });

  test("unknown docs page is a 404", async ({ page }) => {
    const res = await page.goto("/docs/does-not-exist");
    expect(res?.status()).toBe(404);
  });
});
