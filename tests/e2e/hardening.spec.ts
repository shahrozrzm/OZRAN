/** What a creator or an injected piece of HTML must not be able to do, and a decision about a text nobody has read. */
import { expect, test } from "@playwright/test";
import { signIn, sql } from "./helpers";

test("the picture of a token is never fetched from a server its creator may own (S-6)", async ({ page }) => {
  const asked: string[] = [];
  await page.route(/tracker\.example|static\.datapi\.jup\.ag/, (r) => { asked.push(new URL(r.request().url()).host); return r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>' }); });
  await page.route("**/api/market/tokens**", (r) => r.fulfill({ json: { ok: true, data: { items: [["AAA", "https://tracker.example/a.svg"], ["BBB", "https://static.datapi.jup.ag/b.svg"]].map(([s, icon], i) => ({
    id: s.toLowerCase(), symbol: s, name: `Token ${s}`, icon, chain: "solana", rank: i + 1, priceUsd: 1, change1h: 0, change24h: 1, change7d: 0, marketCap: 1, fdv: 1, volume24h: 1, liquidity: 1, sparkline: [] })), total: 2 } } }));
  await page.goto("/en/app/market");
  // Pictures are loaded when they come into view, so both rows are brought there.
  await page.locator('a[href$="/app/market/aaa"]').first().scrollIntoViewIfNeeded();
  await page.locator('img[src="https://static.datapi.jup.ag/b.svg"]').first().scrollIntoViewIfNeeded();
  await expect.poll(() => asked).toContain("static.datapi.jup.ag");
  await expect(page.locator('img[src*="tracker.example"]')).toHaveCount(0);
  expect(asked).not.toContain("tracker.example");
});

test("script in an attribute of injected HTML does not run (M-5)", async ({ page }) => {
  await page.goto("/en");
  const ran = await page.evaluate(async () => {
    const w = window as unknown as { __ran?: string[] };
    w.__ran = [];
    const box = document.createElement("div");
    box.innerHTML = `<img src="/no-such-picture.png" onerror="window.__ran.push('error')"><button onclick="window.__ran.push('click')">x</button>`;
    const failed = new Promise((r) => box.querySelector("img")!.addEventListener("error", r));
    document.body.append(box);
    box.querySelector("button")!.click();
    await failed;
    box.remove();
    return w.__ran;
  });
  expect(ran).toEqual([]);
});

test("the offline page's button still loads the page again", async ({ page }) => {
  await page.goto("/offline.html");
  await Promise.all([page.waitForEvent("load"), page.getByRole("button").click()]);
});

test("a project that changed while a moderator read it is shown again before it can be approved (BUG-043)", async ({ page, context, baseURL }) => {
  const { address } = await signIn(page.request, context, baseURL!);
  const id = `e2e_mod_${address.slice(0, 12)}`;
  const [{ userId }] = await sql<{ userId: string }>(`SELECT "userId" FROM "Wallet" WHERE address = $1`, [address]);
  await sql(`INSERT INTO "AdminRole" (id, name) VALUES ($1, $1)`, [id]);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT $1 || p, $1, p FROM unnest(ARRAY['admin.access','admin.projects.view','admin.projects.moderate']) p`, [id]);
  await sql(`UPDATE "User" SET "adminRoleId" = $1 WHERE id = $2`, [id, userId]);
  await sql(`INSERT INTO "Project" (id, slug, "ownerId", name, "tokenName", "tokenSymbol", description, status, "updatedAt") VALUES ($1, $1, $2, 'First text', 'MOD', 'MOD', 'What the moderator read.', 'PENDING_REVIEW', now() - interval '1 hour')`, [id, userId]);
  const status = async () => (await sql<{ status: string }>(`SELECT status FROM "Project" WHERE id = $1`, [id]))[0].status;
  try {
    await page.goto(`/en/app/launchpad/${id}`);
    await expect(page.getByRole("heading", { name: "First text" })).toBeVisible();
    await page.getByTestId("mod-approve").click();
    await expect(page.getByTestId("mod-confirm")).toBeVisible();
    await sql(`UPDATE "Project" SET name = 'Second text', "updatedAt" = now() WHERE id = $1`, [id]);
    await page.getByTestId("mod-confirm").click();
    await expect(page.getByRole("heading", { name: "Second text" })).toBeVisible();
    await expect(page.getByTestId("mod-confirm")).toHaveCount(0);
    expect(await status()).toBe("PENDING_REVIEW");
    await page.getByTestId("mod-approve").click();
    await page.getByTestId("mod-confirm").click();
    await expect.poll(status).toBe("APPROVED");
  } finally {
    await sql(`DELETE FROM "Project" WHERE id = $1`, [id]);
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE id = $1`, [userId]);
    await sql(`DELETE FROM "AdminRole" WHERE id = $1`, [id]);
  }
});
