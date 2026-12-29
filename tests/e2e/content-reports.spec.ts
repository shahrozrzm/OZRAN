/** Reports about content and what staff do with them (CR-11). The rules themselves: tests/integration/content-reports.db.test.ts. */
import { expect, test, type BrowserContext } from "@playwright/test";
import { trustScore } from "../../src/lib/trust/score";
import { signIn, sql } from "./helpers";

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("a visitor without an account reports a project; staff take it off the site and put it back", async ({ page, browser, baseURL }) => {
  const id = `e2e_rep_${Date.now()}`, slug = id.replaceAll("_", "-");
  const [ownerCtx, staffCtx] = [await browser.newContext({ baseURL }), await browser.newContext({ baseURL })];
  const account = async (ctx: BrowserContext) => {
    const { address } = await signIn(ctx.request, ctx, baseURL!);
    return (await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]))[0].id;
  };
  const [ownerId, staffId] = [await account(ownerCtx), await account(staffCtx)];
  // Uploaded the way people do it, so the test holds for every picture store.
  const uploaded = await ownerCtx.request.post("/api/uploads", { headers: { Origin: baseURL! }, multipart: { file: { name: "logo.png", mimeType: "image/png", buffer: Buffer.from(PIXEL, "base64") } } });
  const picture: string = (await uploaded.json()).data.url;
  await sql(`INSERT INTO "Project" (id, slug, "ownerId", name, "tokenName", "tokenSymbol", description, status, network, "logoUrl", "updatedAt") VALUES ($1, $2, $3, 'E2E Copied Bank', 'Copied Bank', 'BANK', 'We are your bank', 'APPROVED', 'devnet', $4, now())`, [id, slug, ownerId, picture]);
  await sql(`INSERT INTO "AdminRole" (id, name, description) VALUES ($1, $1, 'test')`, [id]);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT $1 || p, $1, p FROM unnest(ARRAY['admin.access','admin.projects.view','admin.projects.moderate']) p`, [id]);
  await sql(`UPDATE "User" SET "adminRoleId" = $2 WHERE id = $1`, [staffId, id]);
  try {
    expect((await page.request.get(picture)).status()).toBe(200);
    await page.goto(`/app/launchpad/${slug}`);
    await page.getByTestId("report-open").click();
    const form = page.getByRole("dialog");
    await expect(form).toContainText("Report E2E Copied Bank");
    await expect(form.getByRole("link", { name: "What is not allowed" })).toHaveAttribute("href", "/legal/acceptable-use");
    await expect(form.getByTestId("report-send")).toBeDisabled();
    await form.getByTestId("report-reason").selectOption("impersonation");
    await form.getByTestId("report-details").fill("This is the logo of our bank.");
    await form.getByTestId("report-send").click();
    await expect(form.getByTestId("report-sent")).toContainText("OZRAN staff will check it");

    const staff = await staffCtx.newPage();
    await staff.goto("/app/admin?tab=reported");
    const row = staff.getByTestId("reported-row").filter({ hasText: "This is the logo of our bank." });
    await expect(row).toContainText("E2E Copied Bank");
    await expect(row).toContainText("Pretends to be someone else");
    await expect(row).toContainText("a visitor");
    await row.getByTestId("reported-remove").click();
    await expect(staff.getByRole("dialog")).toContainText("only its owner and staff can still open it");
    await staff.getByTestId("reported-note").fill("short");
    await expect(staff.getByTestId("reported-confirm")).toBeDisabled();
    await staff.getByTestId("reported-note").fill("Uses the logo of a real bank");
    await staff.getByTestId("reported-confirm").click();
    await expect(row).toHaveCount(0);

    // Gone for everyone else: the page, its place in the list and the picture.
    expect((await page.request.get(`/api/projects/${slug}`)).status()).toBe(404);
    expect((await page.request.get(picture)).status()).toBe(404);
    expect(JSON.stringify(await (await page.request.get("/api/projects?network=devnet")).json())).not.toContain(slug);

    await staff.getByRole("button", { name: /^Removed/ }).click();
    await expect(row).toContainText("Uses the logo of a real bank");
    await expect(row).toContainText("Can be put back until");
    await row.getByTestId("reported-restore").click();
    await staff.getByTestId("reported-note").fill("The bank wrote to us, it is theirs");
    await staff.getByTestId("reported-confirm").click();
    await expect(row).toHaveCount(0);
    expect((await page.request.get(picture)).status()).toBe(200);
    expect(await sql(`SELECT status FROM "Project" WHERE id = $1`, [id])).toEqual([{ status: "PENDING_REVIEW" }]);
    const told = await sql<{ title: string }>(`SELECT title FROM "Notification" WHERE "userId" = $1 AND type = 'PROJECT_UPDATE' ORDER BY "createdAt"`, [ownerId]);
    expect(told.map((n) => n.title)).toEqual(["notifications.projectSuspended.title", "notifications.projectReinstated.title"]);
  } finally {
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE id = $1`, [staffId]);
    await sql(`DELETE FROM "AdminRole" WHERE id = $1`, [id]);
    await sql(`DELETE FROM "ContentReport" WHERE "targetId" = $1`, [id]);
    await sql(`DELETE FROM "Project" WHERE id = $1`, [id]);
    await ownerCtx.close(); await staffCtx.close();
  }
});

test("only a token made or launched here can be reported from its Trust Score page", async ({ page }) => {
  const MINT = "So11111111111111111111111111111111111111112", now = Math.floor(Date.now() / 1000);
  let ozran: object | null = null;
  await page.route(`**/api/trust/${MINT}**`, (r) => r.fulfill({ json: { ok: true, data: {
    ...trustScore({ network: "devnet", program: "SPL_TOKEN", mintAuthority: null, freezeAuthority: null, extensions: [], metadata: { source: "metaplex", isMutable: true }, holders: [], creation: { blockTime: now, exact: true }, creator: null, market: null, lp: null, nowSec: now }),
    network: "devnet", mint: MINT, name: "Copied Coin", symbol: "COPY", icon: null, program: "SPL_TOKEN", decimals: 9, supply: "1", mintAuthority: null, freezeAuthority: null, extensions: [], holders: [],
    creator: null, createdAt: now, createdExact: true, market: null, pools: [], lp: null, limitations: [], fetchedAt: new Date().toISOString(), ozran,
  } } }));
  let sent: unknown;
  await page.route("**/api/reports", async (r) => { sent = r.request().postDataJSON(); await r.fulfill({ status: 201, json: { ok: true, data: { received: true } } }); });
  await page.goto(`/app/trust/${MINT}?network=devnet`);
  await expect(page.getByTestId("trust-report")).toBeVisible();
  await expect(page.getByTestId("report-open")).toHaveCount(0);

  ozran = { made: true, curve: null, vesting: null, creator: null };
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`/fa/app/trust/${MINT}?network=devnet`);
  await page.getByTestId("report-open").click();
  await page.getByTestId("report-reason").selectOption("copyright");
  await page.getByTestId("report-send").click();
  await expect(page.getByTestId("report-sent")).toContainText("سپاس از شما");
  expect(sent).toEqual({ type: "token", id: MINT, network: "devnet", reason: "copyright" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
