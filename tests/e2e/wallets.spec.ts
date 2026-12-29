import { expect, test } from "@playwright/test";

// The server allows 20 sign-in requests a minute per address, and the whole suite runs from one: each test here signs
// in as a visitor of its own (as page-weight.spec.ts does).
test.beforeEach(async ({ page }, info) => {
  const ip = `198.51.100.${20 + (info.line % 200)}`;
  await page.route("**/api/auth/wallet/**", (r) => r.continue({ headers: { ...r.request().headers(), "x-real-ip": ip } }));
});

test.describe("wallet picker", () => {
  test("desktop: lists popular Solana wallets with install links, more behind a toggle", async ({ page }) => {
    await page.goto("/en/app/market");
    await page.getByRole("button", { name: /connect wallet/i }).first().click();
    const picker = page.getByTestId("wallet-picker");
    await expect(picker.getByText("Phantom", { exact: true })).toBeVisible();
    await expect(picker.getByText("MetaMask", { exact: true })).toBeVisible();
    await expect(picker.getByText("OKX Wallet")).toHaveCount(0);
    await picker.getByTestId("more-wallets").click();
    for (const name of ["Trust Wallet", "Coinbase Wallet", "OKX Wallet", "Bitget Wallet"]) await expect(picker.getByText(name)).toBeVisible();
    await expect(picker.getByRole("link", { name: /install/i }).first()).toHaveAttribute("href", /^https:\/\//);
  });
});

test.describe("wallet picker on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", hasTouch: true });
  test("offers to open OZRAN inside wallet apps", async ({ page, baseURL }) => {
    await page.goto("/en");
    await page.getByRole("button", { name: /connect wallet/i }).first().click();
    const picker = page.getByTestId("wallet-picker");
    await expect(picker.getByTestId("open-in-wallet-primary")).toHaveAttribute("href", /^https:\/\/phantom\.app\/ul\/browse\//);
    await picker.getByTestId("more-wallets").click();
    await expect(picker.getByRole("link", { name: "Open in Trust Wallet" })).toHaveAttribute("href", /link\.trustwallet\.com\/open_url\?coin_id=501/);
    await expect(picker.getByRole("link", { name: "Open in MetaMask" })).toHaveAttribute("href", `https://link.metamask.io/dapp/${new URL(baseURL!).host}/`);
  });
});

test.describe("inside a wallet's in-app browser on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Phantom/ios", hasTouch: true });
  test("connects Phantom and signs in with one tap", async ({ page, context }) => {
    const { installFakePhantom } = await import("./helpers");
    const { address } = await installFakePhantom(context);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // On a phone the app header shows "Sign in", which leads here.
    await page.goto("/en/auth");
    await page.getByTestId("auth-connect-wallet").click();
    const picker = page.getByTestId("wallet-picker");
    // Inside the wallet, the wallet itself is offered, never a link that reopens the page in the wallet.
    await expect(picker.getByTestId("open-in-wallet-primary")).toHaveCount(0);
    await picker.getByRole("button", { name: /phantom/i }).click();
    await expect(page.getByText(/signed in/i).first()).toBeVisible({ timeout: 15_000 });
    const session = await (await page.request.get("/api/auth/session")).json();
    expect(session.data.user.wallets.map((w: { address: string }) => w.address)).toContain(address);
    expect(errors).toEqual([]);
  });
});

test.describe("a wallet that fails inside itself", () => {
  test("signs in with the wallet's own sign-in request (BUG-025)", async ({ page, context }) => {
    const { installFakePhantom } = await import("./helpers");
    const { address } = await installFakePhantom(context, { signMessageFails: true });
    await page.goto("/en/auth");
    await page.getByTestId("auth-connect-wallet").click();
    await page.getByTestId("wallet-picker").getByRole("button", { name: /phantom/i }).click();
    await expect(page.getByText(/signed in/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Unexpected error")).toHaveCount(0);
    const session = await (await page.request.get("/api/auth/session")).json();
    expect(session.data.user.wallets.map((w: { address: string }) => w.address)).toContain(address);
  });
});

// Solflare as the Wallet Standard shows it. This proves OZRAN's side only; the real app needs docs/MANUAL_VERIFICATION.md.
test.describe("Solflare", () => {
  for (const [where, use] of [["desktop", {}], ["its own browser on a phone", { viewport: { width: 390, height: 844 }, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Solflare" }]] as const) {
    test.describe(where, () => {
      test.use(use);
      test("connects, signs in, stays signed in after a reload and signs out", async ({ page, context }) => {
        const { installFakePhantom } = await import("./helpers");
        const { address } = await installFakePhantom(context, { name: "Solflare" });
        await page.goto("/en/auth");
        await page.getByTestId("auth-connect-wallet").click();
        const picker = page.getByTestId("wallet-picker");
        if (where !== "desktop") await expect(picker.getByTestId("open-in-wallet-primary")).toHaveCount(0);
        await picker.getByRole("button", { name: /solflare/i }).click();
        await expect(page.getByText(/signed in/i).first()).toBeVisible({ timeout: 15_000 });
        const wallets = async () => (await (await page.request.get("/api/auth/session")).json()).data.user?.wallets.map((w: { address: string }) => w.address) ?? null;
        expect(await wallets()).toEqual([address]);
        await page.reload();
        expect(await wallets()).toEqual([address]);
        const out = await page.request.post("/api/auth/logout", { data: {}, headers: { Origin: new URL(page.url()).origin } });
        expect(out.ok()).toBe(true);
        expect(await wallets()).toBeNull();
      });
    });
  }
  test.describe("a phone browser", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
    test("is sent into the Solflare app with this page's address", async ({ page, baseURL }) => {
      await page.goto("/en/auth");
      await page.getByTestId("auth-connect-wallet").click();
      const href = (await page.getByTestId("wallet-picker").locator('a[href^="https://solflare.com/ul/v1/browse/"]').first().getAttribute("href"))!;
      const u = new URL(href);
      expect(decodeURIComponent(u.pathname.replace("/ul/v1/browse/", ""))).toMatch(new RegExp(`^${baseURL}/`));
      expect(u.searchParams.get("ref")).toBe(baseURL);
    });
  });
});

// BUG-143: an iPad calls itself a Mac, so it was offered browser extensions, which it cannot install.
test.describe("wallet picker on an iPad", () => {
  test.use({ viewport: { width: 820, height: 1180 }, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", hasTouch: true });
  test("offers to open the wallet apps, not to install extensions", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "maxTouchPoints", { get: () => 5 }));
    await page.goto("/en/auth");
    await page.getByTestId("auth-connect-wallet").click();
    const picker = page.getByTestId("wallet-picker");
    await expect(picker.getByTestId("phantom-connect")).toHaveAttribute("href", /^https:\/\/phantom\.app\/ul\/v1\/connect\?/);
    await expect(picker.getByTestId("open-in-wallet-primary")).toHaveAttribute("href", /^https:\/\/phantom\.app\/ul\/browse\//);
    await expect(picker.getByText("Not installed")).toHaveCount(0);
  });
});

test.describe("wallet picker on an Android phone", () => {
  test.use({ viewport: { width: 412, height: 915 }, userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36", hasTouch: true, isMobile: true });
  test("still offers to open OZRAN in Phantom when the phone wallet adapter is available", async ({ page }) => {
    await page.goto("/en/auth");
    await page.getByTestId("auth-connect-wallet").click();
    const picker = page.getByTestId("wallet-picker");
    await expect(picker.getByTestId("open-in-wallet-primary")).toHaveAttribute("href", /^https:\/\/phantom\.app\/ul\/browse\//);
  });
});

test.describe("phone browser → Phantom app → back to OZRAN", () => {
  test.use({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", hasTouch: true });

  test("connects in Phantom, returns, signs in Phantom, returns signed in", async ({ page, context }) => {
    const { routeFakePhantomDeeplinks } = await import("./helpers");
    const { address } = await routeFakePhantomDeeplinks(context);
    await page.goto("/fa/auth?next=/app/portfolio");
    await page.getByTestId("auth-connect-wallet").click();
    await page.getByTestId("phantom-connect").click();
    // Back from Phantom with the connection: one tap to sign.
    await expect(page).toHaveURL(/\/fa\/auth\/phantom$/);
    await page.getByTestId("phantom-sign").click();
    await expect(page.getByTestId("phantom-done")).toBeVisible();
    await expect(page).toHaveURL(/\/fa\/app\/portfolio/);
    const session = await (await page.request.get("/api/auth/session")).json();
    expect(session.data.user.wallets.map((w: { address: string }) => w.address)).toContain(address);
  });

  // BUG-039: an iPhone keeps the storage of a home-screen app apart from Safari, and Phantom always returns to Safari.
  // Two browser contexts stand for the two; they share nothing but the server.
  for (const sign of ["navigator.standalone", "display-mode"] as const) {
    test(`home-screen app (${sign}): the sign-in finishes in Safari and the app is signed in when it is opened again (BUG-039)`, async ({ page, context, browser, baseURL }) => {
      const { routeFakePhantomDeeplinks, randomIp, stayOnPhantomLink } = await import("./helpers");
      const ip = randomIp();
      await page.addInitScript((by) => {
        if (by === "navigator.standalone") return void Object.defineProperty(navigator, "standalone", { value: true });
        const real = window.matchMedia.bind(window);
        window.matchMedia = (q) => (/display-mode: standalone/.test(q) ? { ...real("all"), matches: true, media: q, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList : real(q));
      }, sign);
      await routeFakePhantomDeeplinks(context, { ip });
      const tapped = await stayOnPhantomLink(context);
      await page.goto("/fa/auth?next=/app/portfolio");
      const userAgent = await page.evaluate(() => navigator.userAgent);
      await page.getByTestId("auth-connect-wallet").click();
      await expect(page.getByTestId("home-screen-steps")).toContainText("Safari");
      await page.getByTestId("phantom-connect").click();
      const link = await tapped(page);
      const secret = await page.evaluate(() => JSON.parse(localStorage.getItem("ozran.appLink")!).secret as string);
      expect(decodeURIComponent(link)).not.toContain(secret);

      const other = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, userAgent });
      const { address } = await routeFakePhantomDeeplinks(other, { ip });
      const safari = await other.newPage();
      await safari.goto(link);
      await expect(safari).toHaveURL(/\/fa\/auth\/phantom$/); // the one-time key has left the address bar
      await expect(safari.getByTestId("phantom-app-notice")).toBeVisible();
      await safari.getByTestId("phantom-sign").click();
      await expect(safari.getByTestId("phantom-back-to-app")).toBeVisible();

      // Opened again from its icon: signed in without another tap, on the page that was asked for.
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await expect(page).toHaveURL(/\/fa\/app\/portfolio/, { timeout: 20_000 });
      const session = await (await page.request.get("/api/auth/session")).json();
      expect(session.data.user.wallets.map((w: { address: string }) => w.address)).toEqual([address]);
      expect(await page.evaluate(() => localStorage.getItem("ozran.appLink"))).toBeNull();
      await other.close();
    });
  }

  test("home-screen app: closed by the phone meanwhile, it still signs in when it starts; from another network it does not (BUG-039)", async ({ browser, baseURL }) => {
    const { routeFakePhantomDeeplinks, randomIp, stayOnPhantomLink } = await import("./helpers");
    const opts = { baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" };
    // Cloudflare's runtime sets the address itself, so from one computer there is only one (E2E_ONE_ADDRESS).
    for (const same of process.env.E2E_ONE_ADDRESS ? [true] : [true, false]) {
      const ip = randomIp();
      const app = await browser.newContext(opts), safariCtx = await browser.newContext(opts);
      await app.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
      await routeFakePhantomDeeplinks(app, { ip: same ? ip : randomIp() });
      await routeFakePhantomDeeplinks(safariCtx, { ip });
      const tapped = await stayOnPhantomLink(app);
      const page = await app.newPage();
      await page.goto("/en/auth");
      await page.getByTestId("auth-connect-wallet").click();
      await page.getByTestId("phantom-connect").click();
      const link = await tapped(page);
      await page.close();
      const safari = await safariCtx.newPage();
      await safari.goto(link);
      await safari.getByTestId("phantom-sign").click();
      await expect(safari.getByTestId("phantom-back-to-app")).toBeVisible();
      const again = await app.newPage();
      await again.goto("/en/app"); // the icon opens the start page
      await expect(again.getByText(same ? "Signed in" : /could not be moved to this app/).first()).toBeVisible({ timeout: 20_000 });
      const user = (await (await again.request.get("/api/auth/session")).json()).data.user;
      if (same) expect(user.wallets).toHaveLength(1);
      else expect(user).toBeNull();
      await app.close(); await safariCtx.close();
    }
  });

  test("an answer that arrives in another browser says so, and starting again there works (BUG-039)", async ({ page, context, browser, baseURL }) => {
    const { routeFakePhantomDeeplinks } = await import("./helpers");
    await routeFakePhantomDeeplinks(context);
    await page.goto("/fa/auth");
    const userAgent = await page.evaluate(() => navigator.userAgent);
    await page.getByTestId("auth-connect-wallet").click();
    const back = page.waitForRequest((r) => r.isNavigationRequest() && /\/auth\/phantom\?/.test(r.url()));
    await page.getByTestId("phantom-connect").click();
    const answer = (await back).url();
    const other = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, userAgent });
    await routeFakePhantomDeeplinks(other);
    const safari = await other.newPage();
    await safari.goto(answer);
    await expect(safari.getByTestId("phantom-error")).toBeVisible();
    await expect(safari.getByTestId("phantom-sign")).toHaveCount(0);
    await safari.locator('[data-testid="phantom-return"] a[href$="/auth"]').click();
    await safari.getByTestId("auth-connect-wallet").click();
    await safari.getByTestId("phantom-connect").click();
    await safari.getByTestId("phantom-sign").click();
    await expect(safari).toHaveURL(/\/fa\/app/);
    await other.close();
  });

  test("when Phantom cannot sign, its own sign-in request is offered and works (BUG-025)", async ({ page, context }) => {
    const { routeFakePhantomDeeplinks } = await import("./helpers");
    const { address, seen } = await routeFakePhantomDeeplinks(context, { fail: ["signMessage"] });
    await page.goto("/fa/auth?next=/app/portfolio");
    await page.getByTestId("auth-connect-wallet").click();
    await page.getByTestId("phantom-connect").click();
    await page.getByTestId("phantom-sign").click();
    await expect(page.getByTestId("phantom-wallet-error")).toContainText("-32603");
    await expect(page.getByTestId("phantom-inside")).toHaveAttribute("href", /^https:\/\/phantom\.app\/ul\/browse\/.+%2Ffa%2Fauth%3Fnext%3D%252Fapp%252Fportfolio\?ref=/);
    await page.getByTestId("phantom-signin").click();
    await expect(page).toHaveURL(/\/fa\/app\/portfolio/);
    expect(seen).toEqual(["connect", "signMessage", "signIn"]);
    const session = await (await page.request.get("/api/auth/session")).json();
    expect(session.data.user.wallets.map((w: { address: string }) => w.address)).toContain(address);
  });

  test("when both ways fail, only opening OZRAN inside Phantom is left, and nobody is signed in", async ({ page, context }) => {
    const { routeFakePhantomDeeplinks } = await import("./helpers");
    await routeFakePhantomDeeplinks(context, { fail: ["signMessage", "signIn"] });
    await page.goto("/en/auth");
    await page.getByTestId("auth-connect-wallet").click();
    await page.getByTestId("phantom-connect").click();
    await page.getByTestId("phantom-sign").click();
    await page.getByTestId("phantom-signin").click();
    await expect(page).toHaveURL(/\/auth\/phantom$/);
    await expect(page.getByTestId("phantom-inside")).toBeVisible();
    await expect(page.getByTestId("phantom-signin")).toHaveCount(0);
    expect((await (await page.request.get("/api/auth/session")).json()).data.user).toBeNull();
  });

  test("a signature on a different text is refused, and the other way in stays open", async ({ page, context }) => {
    const { routeFakePhantomDeeplinks } = await import("./helpers");
    await routeFakePhantomDeeplinks(context, { fail: ["signMessage"], changesText: true });
    await page.goto("/en/auth");
    await page.getByTestId("auth-connect-wallet").click();
    await page.getByTestId("phantom-connect").click();
    await page.getByTestId("phantom-sign").click();
    await page.getByTestId("phantom-signin").click();
    await expect(page.getByTestId("phantom-error")).toBeVisible();
    await expect(page.getByTestId("phantom-inside")).toBeVisible();
    expect((await (await page.request.get("/api/auth/session")).json()).data.user).toBeNull();
  });

  test("declining in Phantom shows a clear message", async ({ page, context }) => {
    const { routeFakePhantomDeeplinks } = await import("./helpers");
    await routeFakePhantomDeeplinks(context, { decline: "connect" });
    await page.goto("/en/auth");
    await page.getByTestId("auth-connect-wallet").click();
    await page.getByTestId("phantom-connect").click();
    await expect(page.getByTestId("phantom-error")).toHaveText(/declined/i);
  });
});
