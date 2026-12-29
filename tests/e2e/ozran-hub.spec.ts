import { expect, test, type Page } from "@playwright/test";
import { installFakePhantom, signIn, sql } from "./helpers";

const json = (data: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data }) });

test.describe("OZRAN Token Hub before launch", () => {
  test("shows no market figures and no address, keeps Buy and Sell locked and asks no market provider", async ({ page }) => {
    const calls: string[] = [];
    page.on("request", (r) => { const u = new URL(r.url()); if (/\/api\/(market|trade|platform\/ozrn)/.test(u.pathname)) calls.push(u.pathname); });
    await page.goto("/ozran");
    await expect(page.getByTestId("ozrn-status")).toHaveText("Token not yet launched");
    await expect(page.getByTestId("ozrn-no-mint")).toHaveText("Not published yet");
    await expect(page.getByTestId("hub-stats").getByText("Not yet launched")).toHaveCount(8);
    await expect(page.getByTestId("hub-stats")).not.toContainText(/[$€]\s?\d/);
    await expect(page.getByTestId("hub-chart-pre")).toBeVisible();
    // The owner's plan of 27 December, shown as a plan.
    const plan = page.getByTestId("hub-tokenomics");
    for (const text of ["1,000,000,000", "700,000,000", "70%", "over 24 months", "20%", "Not locked", "No token has been created", "can change until the token exists"]) await expect(plan).toContainText(text);
    // Neither place nor date is decided, and no link leads to a token: any such link would be to a fake.
    await expect(page.locator("#plan")).toContainText("not decided");
    await expect(page.getByTestId("hub-plan").locator("li")).toHaveCount(3);
    await expect(page.getByTestId("hub-pump")).toHaveCount(0);
    await expect(page.locator('a[href*="pump.fun"]')).toHaveCount(0);
    await expect(page.getByTestId("hub-trade-button")).toBeDisabled();
    await expect(page.getByTestId("hub-trade-button")).toHaveText("Buying is not open");
    await page.getByTestId("hub-trade-locked").getByRole("button", { name: "Sell", exact: true }).click();
    await expect(page.getByTestId("hub-trade-button")).toBeDisabled();
    await expect(page.getByTestId("hub-checks").locator('[data-passed="true"]')).toHaveCount(0);
    expect(calls).toEqual([]);
  });

  test("the share button passes on the address of the page, without anything after it", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { out: string[] };
      w.out = [];
      Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => { w.out.push(t); } } });
    });
    await page.goto("/fa/ozran?ref=abc");
    await page.getByTestId("hub-share").click();
    await expect(page.getByTestId("hub-share")).toContainText("کپی شد");
    expect((await page.evaluate(() => (window as unknown as { out: string[] }).out)).map((u) => new URL(u).pathname + new URL(u).search)).toEqual(["/fa/ozran"]);
  });

  test("the old address redirects and every menu leads to the hub", async ({ page, request }) => {
    for (const [from, to] of [["/ozrn", "/ozran"], ["/fa/ozrn", "/fa/ozran"]]) {
      const r = await request.get(from, { maxRedirects: 0 });
      expect(r.status()).toBe(308);
      expect(new URL(r.headers().location, "http://x").pathname).toBe(to);
    }
    await page.goto("/");
    await expect(page.getByTestId("ozrn-teaser")).toHaveAttribute("href", "/ozran");
    // Near the top, and before launch it warns of fakes and shows no address.
    const home = page.getByTestId("ozrn-home");
    await expect(home).toContainText("any token called OZRAN or OZRN is not ours");
    await expect(page.getByTestId("home-mint")).toHaveCount(0);
    expect(await home.evaluate((e) => (e.compareDocumentPosition(document.querySelector('[data-testid="roadmap-highlights"]')!) & 4) !== 0)).toBe(true);
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "OZRAN Token" })).toHaveAttribute("href", "/ozran");
    await page.goto("/app");
    await expect(page.locator('a[href="/ozran"]').first()).toBeAttached();
  });

  test("has its own address, languages and picture for search and sharing, without a price", async ({ request }) => {
    const html = await (await request.get("/fa/ozran")).text();
    expect(html).toMatch(/<link rel="canonical" href="[^"]*\/fa\/ozran"/);
    expect(html).toMatch(/hrefLang="es" href="[^"]*\/es\/ozran"/i);
    expect(html).toMatch(/og:image" content="[^"]*\/og\/ozran-token\.png/);
    expect(html).not.toMatch(/"@type":"(Product|Offer)"/);
    expect((await request.get("/og/ozran-token.png")).headers()["content-type"]).toBe("image/png");
  });

  test("a wallet can connect on the page and Buy stays locked", async ({ page, context }) => {
    await installFakePhantom(context);
    await page.goto("/ozran");
    const box = page.getByTestId("hub-trade-locked");
    await box.getByRole("button", { name: /Connect Wallet/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Phantom/ }).first().click();
    await expect(box.getByRole("button", { name: /Connect Wallet/ })).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId("hub-trade-button")).toBeDisabled();
  });

  test("phone: no sideways scroll in any direction of writing", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    for (const p of ["/ozran", "/fa/ozran", "/ru/ozran", "/community", "/ar/community"]) {
      await page.goto(p);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), p).toBeLessThanOrEqual(0);
    }
  });
});

async function makeEditor(page: Page, address: string, perms: string[]) {
  const [{ id }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]);
  await sql(`INSERT INTO "AdminRole" (id, name, description) VALUES ('e2e_content', 'E2E Content', 'test') ON CONFLICT (name) DO NOTHING`);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT 'e2e_content_' || p, 'e2e_content', p FROM unnest($1::text[]) p ON CONFLICT DO NOTHING`, [perms]);
  await sql(`UPDATE "User" SET "adminRoleId" = 'e2e_content' WHERE id = $1`, [id]);
  return id;
}

test("announcements and extra links: admin only, public after publishing, audited", async ({ page, context, baseURL }) => {
  test.setTimeout(200_000);
  const headers = { Origin: baseURL! };
  const { address } = await signIn(page.request, context, baseURL!);
  expect((await page.request.get("/api/admin/announcements")).status()).toBe(403);
  expect((await page.request.put("/api/admin/community-links", { headers, data: { discord: "https://discord.gg/x" } })).status()).toBe(403);
  const userId = await makeEditor(page, address, ["admin.access", "admin.settings.manage"]);
  const title = `E2E note ${Date.now()}`;
  try {
    await page.goto("/app/admin?tab=content");
    await page.getByTestId("announcement-title").fill(title);
    await page.getByTestId("announcement-body").fill("Written by an automated test.");
    await page.getByTestId("announcement-publish").click();
    await expect(page.getByTestId("admin-announcement").filter({ hasText: title })).toContainText("Published");
    // Another host is refused before it is sent, and by the server.
    await page.getByTestId("link-discord").fill("https://evil.example/ozran");
    await expect(page.getByTestId("links-save")).toBeDisabled();
    expect((await page.request.put("/api/admin/community-links", { headers, data: { discord: "https://evil.example/ozran" } })).status()).toBe(400);
    expect((await page.request.put("/api/admin/community-links", { headers, data: { x: "https://x.com/evil" } })).status()).toBe(400);
    const rows = await sql<{ id: string }>(`SELECT id FROM "Announcement" WHERE title = $1`, [title]);
    expect(rows).toHaveLength(1);
    const audit = await sql(`SELECT 1 FROM "AuditLog" WHERE action = 'admin.announcement.created' AND "targetId" = $1`, [rows[0].id]);
    expect(audit).toHaveLength(1);
    // A question for the FAQ page appears there and not among the news.
    const question = `${title} question?`;
    expect((await page.request.post("/api/admin/announcements", { headers, data: { topic: "faq", category: "community", title: question, body: "An answer.", state: "published" } })).status()).toBe(201);
    // The public list is shared for a minute, so another visit just before this one can delay the new row by that long.
    await expect(async () => {
      await page.goto("/faq");
      await expect(page.getByTestId("more-questions")).toContainText(question, { timeout: 5_000 });
    }).toPass({ timeout: 75_000, intervals: [1000, 5000] });
    // Changes need a recent sign-in; reading does not.
    await sql(`UPDATE "Session" SET "createdAt" = now() - interval '13 hours' WHERE "userId" = $1`, [userId]);
    const stale = await page.request.put("/api/admin/community-links", { headers, data: {} });
    expect([stale.status(), (await stale.json()).error.code]).toEqual([403, "SIGN_IN_AGAIN"]);
    expect((await page.request.get("/api/admin/announcements")).status()).toBe(200);
    await page.goto("/community");
    await expect(page.getByTestId("official-x")).toHaveAttribute("href", "https://x.com/THEOZRAN");
    await expect(page.getByTestId("official-telegram")).toHaveAttribute("href", "https://t.me/OZRANOfficial");
    // The public list is shared for a minute, so ask for it until the new row is there.
    await expect.poll(async () => JSON.stringify(await (await page.request.get("/api/platform/announcements")).json()), { timeout: 75_000, intervals: [1000, 5000] }).toContain(title);
    expect(JSON.stringify(await (await page.request.get("/api/platform/announcements")).json())).not.toContain(question);
  } finally {
    await sql(`DELETE FROM "Announcement" WHERE title LIKE $1`, [`${title}%`]);
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE id = $1`, [userId]);
  }
});

test("Trade on a token page opens the swap with that token", async ({ page }) => {
  const mint = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
  await page.addInitScript(() => localStorage.setItem("ozran.network", "mainnet"));
  await page.route(`**/api/market/token/${mint}`, (r) => r.fulfill(json({ token: { id: mint, chain: "solana", symbol: "JUPTEST", name: "Jupiter", decimals: 6, icon: null, verified: true }, pairs: [], timeframes: ["1h"] })));
  await page.goto(`/app/trade?output=${mint}`);
  // The order form and the market shown beside it are both for that token.
  for (const part of ["terminal-form", "terminal-bar"]) await expect(page.getByTestId(part).getByRole("button", { name: /JUPTEST/ })).toBeVisible({ timeout: 20_000 });
});

test("prices follow the chosen currency, and stay in dollars when there is no rate", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ozran.prefs", JSON.stringify({ currency: "EUR", chartMode: "area", chartTimeframe: "4h" })));
  await page.route("**/api/market/fx", (r) => r.fulfill(json({ rates: { EUR: 0.5 }, fetchedAt: "2026-12-23T00:00:00Z" })));
  await page.route("**/api/market/tokens?*", (r) => r.fulfill(json({ items: [{ id: "So11111111111111111111111111111111111111112", symbol: "SOL", name: "Solana", decimals: 9, icon: null, priceUsd: 200, change24h: 1, change1h: 1, marketCap: 100, liquidity: 100, volume24h: 100, holders: null, fdv: 100, verified: true, createdAt: null, tags: [] }], total: 1, page: 1, pageSize: 50 })));
  await page.goto("/app/market");
  await expect(page.getByText("€100.00").first()).toBeVisible({ timeout: 20_000 });
  await page.unroute("**/api/market/fx");
  await page.route("**/api/market/fx", (r) => r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "UPSTREAM_ERROR", message: "down" } }) }));
  await page.reload();
  await expect(page.getByText("$200.00").first()).toBeVisible({ timeout: 20_000 });
});
