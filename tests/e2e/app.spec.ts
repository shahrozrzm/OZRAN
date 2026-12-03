import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.describe("app (signed out)", () => {
  test("launchpad states that contributions are disabled", async ({ page }) => {
    await page.goto("/app/launchpad");
    await expect(page.getByText("Contributions are not enabled").first()).toBeVisible();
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
    await expect(page.getByRole("heading", { name: "E2E Draft" })).toBeVisible();
    await expect(page.getByText("Draft", { exact: true })).toBeVisible();

    // Drafts are invisible to anyone but the owner and moderators.
    const anon = await request.get(`/api/projects/${project.slug}`, { headers: { Cookie: "" } });
    expect(anon.status()).toBe(404);

    const del = await page.request.delete(`/api/projects/${project.id}`, { headers: { Origin: baseURL! } });
    expect(del.ok()).toBeTruthy();
  });

  test("mutations from another origin are rejected", async ({ page, request, context, baseURL }) => {
    await signIn(request, context, baseURL!);
    const r = await page.request.post("/api/projects", { headers: { Origin: "https://evil.example" }, data: {} });
    expect(r.status()).toBe(403);
  });
});
