import { expect, test } from "@playwright/test";
import { removeProject, signIn } from "./helpers";

test.describe("app (signed out)", () => {
  test("launchpad states that on-chain sales are Devnet-only", async ({ page }) => {
    await page.goto("/app/launchpad");
    await expect(page.getByText("On-chain sales are on Devnet only").first()).toBeVisible();
  });

  test("protected pages ask for sign-in", async ({ page }) => {
    await page.goto("/app/vaults");
    await expect(page.getByRole("link", { name: /sign in/i }).or(page.getByRole("button", { name: /sign in|connect/i })).first()).toBeVisible();
  });

  test("admin API refuses anonymous callers", async ({ request }) => {
    const r = await request.get("/api/admin/overview");
    expect(r.status()).toBe(401);
    expect((await r.json()).ok).toBe(false);
  });

  test("OpenAPI document is served", async ({ request }) => {
    const r = await request.get("/api/openapi.json");
    expect(r.ok()).toBeTruthy();
    expect((await r.json()).openapi).toBe("3.1.0");
  });
});

test.describe("app (signed in)", () => {
  test("wallet sign-in creates a session; admin center stays closed to non-admins", async ({ page, request, context, baseURL }) => {
    const { address } = await signIn(request, context, baseURL!);
    const s = await (await page.request.get("/api/auth/session")).json();
    expect(s.data.user.wallets[0].address).toBe(address);
    expect(s.data.user.isAdmin).toBe(false);

    await page.goto("/app/admin");
    await expect(page.getByText("Admin access required")).toBeVisible();
    expect((await page.request.get("/api/admin/users")).status()).toBe(403);
  });

  test("project draft lifecycle: create, view as owner, hidden from public, delete", async ({ page, request, context, baseURL }) => {
    await signIn(request, context, baseURL!);
    const create = await page.request.post("/api/projects", {
      headers: { Origin: baseURL! },
      data: { name: "E2E Draft", tokenName: "E2E", tokenSymbol: "E2E", network: "devnet", description: "An end-to-end test project that is deleted at the end of the test run." },
    });
    expect(create.status()).toBe(201);
    const { project } = (await create.json()).data;

    await page.goto(`/app/launchpad/${project.slug}`);
    // Sale tab: the on-chain sale API answers, and a draft owner is told what is needed first.
    const sale = (await (await page.request.get(`/api/projects/${project.id}/sale`)).json()).data;
    expect(sale.network).toBe("devnet");
    expect(sale.enabled).toBe(true);
    expect(sale.sale).toBeNull();
    expect([true, false, null]).toContain(sale.deployed);
    // The tab is in the server HTML before React attaches its handler: click until it is selected.
    const tab = page.getByRole("tab", { name: /launch plan/i });
    await expect(async () => {
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    // Whether the sale program is live is read from public Devnet RPC, separately by the test and by the panel, so the
    // two reads can differ: an RPC error gives "unknown" (null), never "not deployed". The panel must show one of the
    // three honest states, and the owner's next step when the program is reachable.
    const notice = page.getByText(/^(No on-chain sale|Sale program is not live yet|Network status unknown)$/);
    await expect(notice).toBeVisible();
    if ((await notice.textContent()) === "No on-chain sale") {
      await expect(page.getByText("Add your token's mint address and get the project approved to create a sale.")).toBeVisible();
    }
    await expect(page.getByRole("heading", { name: "E2E Draft" })).toBeVisible();
    await expect(page.getByText("Draft", { exact: true })).toBeVisible();

    // Drafts are invisible to anyone but the owner and moderators.
    const anon = await request.get(`/api/projects/${project.slug}`, { headers: { Cookie: "" } });
    expect(anon.status()).toBe(404);

    const del = await page.request.delete(`/api/projects/${project.id}`, { headers: { Origin: baseURL! } });
    expect(del.ok()).toBeTruthy();
  });

  test("submitting a project requires accepting the current Launchpad Project Terms, and the acceptance is recorded", async ({ page, request, context, baseURL }) => {
    await signIn(request, context, baseURL!);
    const headers = { Origin: baseURL! };
    const create = await page.request.post("/api/projects", {
      headers,
      data: { name: "E2E Terms", tokenName: "E2ET", tokenSymbol: "E2ET", network: "devnet", description: "An end-to-end test project for the terms acceptance flow; removed when the test ends." },
    });
    const { project } = (await create.json()).data;
    try {
      // The API refuses a submission without acceptance, or with an outdated terms version.
      expect((await page.request.post(`/api/projects/${project.id}/submit`, { headers, data: {} })).status()).toBe(400);
      expect((await page.request.post(`/api/projects/${project.id}/submit`, { headers, data: { acceptTerms: "2000-01-01" } })).status()).toBe(400);

      await page.goto(`/app/launchpad/${project.slug}`);
      await page.getByTestId("submit-review").click();
      const dialog = page.getByTestId("terms-dialog");
      await expect(dialog.getByRole("link", { name: "Launchpad Project Terms" })).toHaveAttribute("href", "/legal/launchpad");
      await expect(page.getByTestId("confirm-submit")).toBeDisabled();
      await page.getByTestId("accept-terms").check();
      await page.getByTestId("confirm-submit").click();
      await expect(page.getByText("Pending review", { exact: true })).toBeVisible();

      const detail = (await (await page.request.get(`/api/projects/${project.id}`)).json()).data.project;
      expect(detail.status).toBe("PENDING_REVIEW");
      expect(detail.termsVersion).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Date.now() - new Date(detail.termsAcceptedAt).getTime()).toBeLessThan(60_000);
    } finally {
      await removeProject(project.id);
    }
  });

  test("mutations from another origin are rejected", async ({ page, request, context, baseURL }) => {
    await signIn(request, context, baseURL!);
    const r = await page.request.post("/api/projects", { headers: { Origin: "https://evil.example" }, data: {} });
    expect(r.status()).toBe(403);
  });
});
