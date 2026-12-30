import { expect, test, devices, type Page } from "@playwright/test";

/** PNG width/height from the IHDR chunk. */
function pngSize(buf: Buffer) {
  expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

test.describe("installable app (PWA)", () => {
  test("manifest is linked, valid, and every icon exists at its declared size", async ({ page, request }) => {
    await page.goto("/");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/icons/apple-touch-icon.png");
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"], meta[name="mobile-web-app-capable"]').first()).toHaveAttribute("content", "yes");
    expect(await page.locator('meta[name="viewport"]').getAttribute("content")).toContain("viewport-fit=cover");

    const res = await request.get("/manifest.webmanifest");
    expect(res.ok()).toBe(true);
    const m = await res.json();
    expect(m).toMatchObject({ name: "OZRAN", short_name: "OZRAN", start_url: "/app", display: "standalone" });
    const purposes = new Set(m.icons.map((i: { purpose: string }) => i.purpose));
    expect(purposes).toEqual(new Set(["any", "maskable"]));
    const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");

    for (const icon of [...m.icons, { src: "/icons/apple-touch-icon.png", sizes: "180x180" }]) {
      const r = await request.get(icon.src);
      expect(r.ok(), icon.src).toBe(true);
      const { w, h } = pngSize(await r.body());
      expect(`${w}x${h}`, icon.src).toBe(icon.sizes);
    }
    for (const s of m.shortcuts) expect((await request.get(s.url)).status(), s.url).toBeLessThan(400);
  });

  test("service worker and offline page are served; the worker never touches /api or other origins", async ({ request }) => {
    const sw = await request.get("/sw.js");
    expect(sw.ok()).toBe(true);
    const src = await sw.text();
    expect(src).toContain('url.pathname.startsWith("/api/")) return;');
    expect(src).toContain("url.origin !== self.location.origin) return;");
    expect(src).toContain('req.method !== "GET") return;');
    const off = await request.get("/offline.html");
    expect(off.ok()).toBe(true);
    expect(await off.text()).toContain("You're offline");
  });
});

test.describe("install button", () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped so the device can be used inside a describe
  const { defaultBrowserType: _b, ...pixel } = devices["Pixel 7"];
  test.use(pixel);

  test("Android/Chrome: appears only after the browser offers install, and calls the browser's own prompt", async ({ page }) => {
    await page.goto("/app");
    await page.getByTestId("mobile-menu").click();
    await expect(page.getByTestId("install-app")).toHaveCount(0);
    await page.evaluate(() => {
      const e = new Event("beforeinstallprompt", { cancelable: true }) as Event & Record<string, unknown>;
      (window as unknown as { __prompted: number }).__prompted = 0;
      e.prompt = async () => { (window as unknown as { __prompted: number }).__prompted++; };
      e.userChoice = Promise.resolve({ outcome: "dismissed" });
      window.dispatchEvent(e);
    });
    const btn = page.getByTestId("install-app").filter({ visible: true }).first();
    await expect(btn).toBeVisible();
    await btn.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __prompted: number }).__prompted)).toBe(1);
    // A prompt can be used once; the button hides until the browser offers again.
    await expect(page.getByTestId("install-app").filter({ visible: true })).toHaveCount(0);
  });
});

test.describe("install on iPhone", () => {
  test.use({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  });

  test("shows Share → Add to Home Screen steps, translated", async ({ page }) => {
    await page.goto("/ar/app");
    await page.getByTestId("mobile-menu").click();
    await page.getByTestId("install-app").filter({ visible: true }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("الشاشة الرئيسية");
    await expect(dialog.locator("ol li")).toHaveCount(3);
  });
});

/** No page may scroll sideways on a phone: that is what makes icons and animations look "broken" on mobile. */
async function expectNoHorizontalOverflow(page: Page) {
  await page.waitForLoadState("load");
  await page.waitForTimeout(400); // entrance animations settle (reduced motion is on, but layout can still shift)
  const { sw, iw, offenders } = await page.evaluate(() => {
    const iw = window.innerWidth;
    const offenders: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > iw + 1 || r.left < -1) {
        // Ignore content inside an element that clips or scrolls it on purpose.
        let p = el.parentElement, clipped = false;
        while (p && p !== document.body) {
          const o = getComputedStyle(p);
          if (/(hidden|auto|scroll|clip)/.test(o.overflowX)) { clipped = true; break; }
          p = p.parentElement;
        }
        if (!clipped && getComputedStyle(el).position !== "fixed") offenders.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`);
      }
    }
    return { sw: document.documentElement.scrollWidth, iw, offenders: offenders.slice(0, 5) };
  });
  expect(sw, `page is ${sw}px wide in a ${iw}px viewport; first offenders: ${offenders.join(" | ")}`).toBeLessThanOrEqual(iw);
}

const ROUTES = [
  "/", "/about", "/docs", "/fees", "/roadmap", "/faq", "/status", "/contact",
  "/app", "/app/market", "/app/scanner/token", "/app/scanner/wallet", "/app/watchlists", "/app/create", "/app/tokens",
  "/app/launchpad", "/app/trade", "/app/trade/limit", "/app/vaults", "/app/portfolio", "/app/analytics", "/app/settings",
];

for (const [label, use] of [
  ["small Android (360px)", { viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
  ["iPhone (390px)", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }],
] as const) {
  test.describe(`mobile layout · ${label}`, () => {
    test.use(use);
    for (const path of ROUTES) {
      test(`${path} fits the screen`, async ({ page }) => {
        const res = await page.goto(path);
        expect(res?.status()).toBeLessThan(400);
        await expectNoHorizontalOverflow(page);
      });
    }
    for (const path of ["/ar", "/ar/app", "/ar/app/trade", "/ar/app/market", "/zh/app/portfolio", "/es/app/launchpad"]) {
      test(`${path} fits the screen (localized)`, async ({ page }) => {
        await page.goto(path);
        await expectNoHorizontalOverflow(page);
      });
    }
    test("mobile drawer opens fully on screen and closes", async ({ page }) => {
      for (const prefix of ["", "/ar"]) {
        await page.goto(`${prefix}/app`);
        await page.getByTestId("mobile-menu").click();
        const drawer = page.locator("aside").filter({ visible: true }).last();
        await expect(drawer).toBeVisible();
        await expect.poll(async () => {
          const b = await drawer.boundingBox();
          return b ? b.x >= -1 && b.x + b.width <= page.viewportSize()!.width + 1 : false;
        }).toBe(true);
        await drawer.getByRole("button").first().click();
        await expect(page.locator("aside").filter({ visible: true })).toHaveCount(0);
      }
    });
  });
}

test("an English link opens in English for a visitor who uses another language (BUG-024)", async ({ page }) => {
  await page.goto("/fa/about");
  // The service worker answers page loads from now on. The development server (WebKit in CI) removes it when a page
  // starts, so the test registers it itself; on a production build that changes nothing.
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(() => undefined));
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 15_000 });
  await page.goto("/en/about");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.goto("/fa/about");
  await expect(page.locator("html")).toHaveAttribute("lang", "fa");
});

test("a link in another language is remembered, also when the service worker answers it (BUG-156)", async ({ page }) => {
  await page.goto("/about");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(() => undefined));
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 15_000 });
  await page.goto("/fa/about");
  await expect.poll(async () => (await page.context().cookies()).find((c) => c.name === "NEXT_LOCALE")?.value).toBe("fa");
  await page.goto("/about"); // an address without a language
  await expect(page).toHaveURL(/\/fa\/about$/);
});
