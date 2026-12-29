import { expect, test } from "@playwright/test";
import { signIn, sql } from "./helpers";

test.describe("Developer API, webhooks and referrals", () => {
  test("an API key is shown once, works on /api/v1, and stops working when revoked", async ({ page, request, context, baseURL }) => {
    await signIn(request, context, baseURL!);
    await page.goto("/app/developer");
    await page.getByTestId("key-name").fill("e2e key");
    await page.getByTestId("key-create").click();
    const key = (await page.getByTestId("api-keys").getByTestId("secret-value").textContent())!;
    expect(key).toMatch(/^ozr_[A-Za-z0-9_-]{43}$/);
    await expect(page.getByTestId("key-row")).toHaveCount(1);

    const call = () => request.get("/api/v1/me/transactions", { headers: { authorization: `Bearer ${key}` } });
    expect((await call()).status()).toBe(200);
    // The key is never readable again from the list.
    expect(JSON.stringify(await (await context.request.get("/api/me/api-keys")).json())).not.toContain(key);

    await page.getByTestId("key-revoke").click();
    await page.getByTestId("confirm-yes").click();
    await expect(page.getByTestId("key-row")).toContainText("Revoked");
    expect((await call()).status()).toBe(401);
  });

  test("a webhook endpoint shows its secret once, refuses local URLs, and logs a test delivery", async ({ page, request, context, baseURL }) => {
    await signIn(request, context, baseURL!);
    await page.goto("/app/developer");
    await page.getByTestId("hook-url").fill("https://localhost/hook");
    await page.getByTestId("hook-create").click();
    await expect(page.getByText("Local or internal host names are not allowed")).toBeVisible();

    await page.getByTestId("hook-url").fill("https://hooks.example.org/ozran-e2e");
    await page.getByTestId("hook-create").click();
    await expect(page.getByTestId("webhooks").getByTestId("secret-value")).toHaveText(/^whsec_/);
    await page.getByTestId("hook-test").click();
    // The receiver does not exist (or is unreachable from the test machine); the attempt is logged either way.
    await expect(page.getByTestId("delivery-log")).toContainText("webhook.test");
  });

  test("a ?ref= link is remembered and credited to the inviter on sign-up, without revealing who joined", async ({ browser, request, context, page, baseURL }) => {
    const inviter = await signIn(request, context, baseURL!);
    await page.goto("/app/referrals");
    await expect(page.getByTestId("referrals")).toContainText("no rewards");
    const link = (await page.getByTestId("ref-link").textContent())!;
    const code = new URL(link).searchParams.get("ref")!;
    expect(code).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);

    const fresh = await browser.newContext();
    try {
      const p2 = await fresh.newPage();
      await p2.goto(`/?ref=${code}`);
      const cookie = (await fresh.cookies()).find((c) => c.name === "ozran_ref");
      expect(cookie).toMatchObject({ value: code, httpOnly: true, sameSite: "Lax" });
      const invitee = await signIn(fresh.request, fresh, baseURL!);
      const [row] = await sql<{ n: string }>(`SELECT count(*)::text AS n FROM "Referral" r JOIN "Wallet" w ON w."userId" = r."referredId" WHERE w.address = $1 AND r.code = $2`, [invitee.address, code]);
      expect(row.n).toBe("1");
    } finally {
      await fresh.close();
    }
    await page.reload();
    await expect(page.getByTestId("referrals")).toContainText("Sign-ups");
    const summary = await (await context.request.get("/api/me/referrals")).json();
    expect(summary.data.total).toBe(1);
    expect(JSON.stringify(summary)).not.toContain(inviter.address);
  });

  test("pages are translated and fit a phone", async ({ page, request, context, baseURL }) => {
    await signIn(request, context, baseURL!);
    await page.setViewportSize({ width: 360, height: 780 });
    for (const [path, heading] of [["/fa/app/developer", "توسعه‌دهندگان"], ["/ar/app/referrals", "الدعوات"]]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    }
  });
});
