import { expect, test } from "@playwright/test";

// Curve A from the Devnet evidence run (migrated, LP burned). Public Devnet RPC can rate-limit CI: tolerate 502.
const CURVE_A = "9wqhzaEypEcA88uZxvg79WFCWVio3vB8My9YBLrSN7jN";

test("curve list shows ranking criteria, the risk notice and a create link", async ({ page }) => {
  await page.goto("/app/launchpad/curves");
  await expect(page.getByTestId("curve-list")).toContainText("High risk");
  await expect(page.getByTestId("rank-criteria")).toContainText("Sorted by Volume → Traders → Newest");
  await page.getByTestId("rank-new").click();
  await expect(page.getByTestId("rank-criteria")).toContainText("Sorted by Newest");
  await page.getByRole("link", { name: "Launch a curve" }).first().click();
  await expect(page).toHaveURL(/\/app\/launchpad\/curves\/new/);
  await expect(page.getByTestId("cc-preview")).toContainText("Enter a token mint");
});

test("curve list API publishes criteria and keeps sponsored apart", async ({ request }) => {
  const res = await request.get("/api/launchpad/curves?network=devnet&tab=graduating");
  expect(res.status()).toBe(200);
  const d = (await res.json()).data;
  expect(d.criteria).toEqual(["progressBps", "volumeSol"]);
  expect(Array.isArray(d.sponsored)).toBe(true);
  expect((await request.get("/api/launchpad/curves?tab=bogus")).status()).toBe(400);
  expect((await request.get("/api/launchpad/curves/not-an-address")).status()).toBe(400);
});

test("curve page shows on-chain protection, migration and the 25/50/75/100% sell buttons", async ({ page, request }) => {
  const res = await request.get(`/api/launchpad/curves/${CURVE_A}?network=devnet`);
  test.skip(res.status() === 502, "Devnet RPC unavailable");
  expect(res.status()).toBe(200);
  await page.goto(`/app/launchpad/curves/${CURVE_A}`);
  await expect(page.getByTestId("curve-phase").first()).toHaveText("Migrated to Raydium");
  await expect(page.getByTestId("curve-protection")).toContainText("Enforced on chain by the program");
  await expect(page.getByTestId("curve-migration")).toContainText("Burned (verified on chain)");
  await page.getByTestId("curve-side-sell").click();
  for (const p of [25, 50, 75, 100]) await expect(page.getByTestId(`curve-sell-${p}`)).toBeVisible();
  await expect(page.getByTestId("curve-trade")).toContainText("This curve no longer trades");
});

test("creator profile has facts with sources and no score", async ({ page }) => {
  await page.goto("/app/launchpad/creators/ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK");
  await expect(page.getByTestId("creator-profile")).toContainText("There is no reputation score");
  await expect(page.getByTestId("creator-signals")).toContainText("Curves launched");
});

test("locks page asks for a wallet or a mint and refuses a bad lookup", async ({ page, request }) => {
  await page.goto("/app/launchpad/locks");
  await expect(page.getByTestId("lock-manager")).toContainText("Connect a wallet to see your locks");
  expect((await request.get("/api/launchpad/locks?network=devnet")).status()).toBe(400);
});
