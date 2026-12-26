import { expect, test, type Page } from "@playwright/test";
import { readdirSync } from "node:fs";
import { installFakePhantom, signIn } from "./helpers";

/**
 * BUG-049: after a sign-in through the Phantom app, a phone's browser has a signed-in account but no connected wallet.
 * The portfolio showed the balance, while the overview and the header of every page said "Connect wallet".
 */
const SOL = 1.2345, short = (a: string, n = 6) => `${a.slice(0, n)}…${a.slice(-n)}`;
async function balances(page: Page) {
  const asked = new Set<string>();
  await page.route("**/api/rpc/**", async (route) => {
    const q = route.request().postDataJSON();
    const one = (c: { id: unknown; method: string; params?: unknown[] }) => {
      if (/^get(Balance|.*ByOwner)$/.test(c.method)) asked.add(String(c.params?.[0]));
      const value = c.method === "getBalance" ? SOL * 1e9 : c.method === "getAccountInfo" ? null : c.method === "getMultipleAccounts" ? ((c.params?.[0] as unknown[]) ?? []).map(() => null) : [];
      return { jsonrpc: "2.0", id: c.id, result: { context: { slot: 1 }, value } };
    };
    await route.fulfill({ json: Array.isArray(q) ? q.map(one) : one(q) });
  });
  return asked;
}
/** Every page of the app whose address holds no id. */
function appPages(dir = "src/app/[locale]/app", url = "/app"): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name.startsWith("[") ? [] : appPages(`${dir}/${e.name}`, e.name.startsWith("(") ? url : `${url}/${e.name}`)) : e.name === "page.tsx" ? [url] : []);
}
/** Pages whose own button signs something at once; it needs a wallet in this browser. */
const SIGNS = ["/app/launchpad/curves/new", "/app/launchpad/locks", "/app/trade"];

test("the overview and the header show the account's wallet and its balance", async ({ page, context, request, baseURL, isMobile }) => {
  const { address } = await signIn(request, context, baseURL!);
  const asked = await balances(page);
  await page.goto("/app");
  const card = page.getByTestId("wallet-card");
  await expect(card.getByTestId("wallet-card-address")).toHaveText(short(address));
  await expect(card).toContainText("1.2345 SOL");
  await expect(card.getByTestId("connect-wallet")).toHaveCount(0);
  expect([...asked]).toEqual([address]);
  if (isMobile) await page.getByTestId("mobile-menu").click();
  await page.getByTestId("wallet-menu").filter({ visible: true }).click();
  await expect(page.getByTestId("wallet-not-connected")).toBeVisible();
  await expect(page.getByRole("menu")).toContainText("1.2345 SOL");
  await page.getByTestId("wallet-change").click();
  await expect(page.getByTestId("wallet-picker")).toBeVisible();
});

for (let part = 0; part < 3; part++) {
  test(`no page asks a signed-in visitor to connect a wallet just to look (${part + 1} of 3)`, async ({ page, context, request, baseURL }) => {
    test.setTimeout(150_000);
    await signIn(request, context, baseURL!);
    await balances(page);
    const pages = appPages();
    expect(pages.length).toBeGreaterThan(30);
    for (const p of pages.filter((_, i) => i % 3 === part)) {
      await page.goto(p);
      await expect(page.getByTestId("wallet-menu").first(), p).toBeAttached({ timeout: 15_000 });
      await expect(page.locator('header [data-testid="connect-wallet"]'), p).toHaveCount(0);
      if (!SIGNS.includes(p)) await expect(page.locator('main [data-testid="connect-wallet"]'), p).toHaveCount(0);
    }
  });
}

test("the locks page lists the locks of the account's wallet", async ({ page, context, request, baseURL }) => {
  const { address } = await signIn(request, context, baseURL!);
  const asked = page.waitForRequest((r) => r.url().includes("/api/launchpad/locks?") && r.url().includes(`wallet=${address}`));
  await page.goto("/app/launchpad/locks");
  await asked;
});

test("the Devnet trade form opens without a connected wallet and asks for one only where it signs", async ({ page, context, request, baseURL }) => {
  await signIn(request, context, baseURL!);
  await balances(page);
  await page.goto("/app/trade");
  await expect(page.locator("main").getByRole("button", { name: "Find", exact: true })).toBeVisible();
});

test("a vault marks the member that belongs to the account, and voting still needs a connected wallet", async ({ page, context, request, baseURL }) => {
  const { address } = await signIn(request, context, baseURL!);
  await balances(page);
  const other = "So11111111111111111111111111111111111111112";
  await page.route("**/api/vaults/test-vault", (r) => r.fulfill({ json: { ok: true, data: {
    vault: { id: "test-vault", name: "Test vault", kind: "TREASURY", custody: "SQUADS_V4", network: "devnet", address: other, multisig: other, verifiedAt: null },
    myWallets: [address],
    onchain: { threshold: 1, timeLock: 0, transactionIndex: "1", members: [{ key: other, mask: 7 }, { key: address, mask: 7 }] },
    holdings: { sol: 0, solValueUsd: null, totalValueUsd: null, holdings: [], pricing: "none" },
    proposals: [{ index: "1", status: "Active", stale: false, approved: [], rejected: [], note: null }],
    readAt: new Date().toISOString(),
  } } }));
  await page.goto("/app/vaults/test-vault");
  await expect(page.locator("main")).toContainText("Test vault");
  await expect(page.locator("main").getByText("You", { exact: true })).toHaveCount(1);
  await expect(page.locator('main [data-testid="connect-wallet"]')).toHaveCount(1);
});

test("a wallet connected in the browser comes first, and signing buttons still ask for one", async ({ page, context, request, baseURL }) => {
  const { address: account } = await signIn(request, context, baseURL!);
  const { address: here } = await installFakePhantom(context);
  await balances(page);
  await page.goto("/app");
  await expect(page.getByTestId("wallet-card-address")).toHaveText(short(account));
  await page.goto("/app/launchpad/locks");
  await page.locator('main [data-testid="connect-wallet"]').first().click();
  await page.getByTestId("wallet-picker").getByRole("button", { name: /phantom/i }).click();
  await expect(page.locator('main [data-testid="connect-wallet"]')).toHaveCount(0);
  await page.goto("/app");
  await expect(page.getByTestId("wallet-card-address")).toHaveText(short(here));
});

test("the wallet button of a public page knows a signed-in visitor", async ({ page, context, request, baseURL }) => {
  await signIn(request, context, baseURL!);
  await balances(page);
  await page.goto("/app");
  await expect(page.getByTestId("wallet-menu").first()).toBeAttached();
  await page.goto("/");
  await expect(page.locator('[data-testid="wallet-menu"]').first()).toBeAttached({ timeout: 15_000 });
});

test.describe("on a phone's browser", () => {
  test.use({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", hasTouch: true });
  test("a signed-in visitor is sent into the wallet app to sign, not around the sign-in again", async ({ page, context, request, baseURL }) => {
    await signIn(request, context, baseURL!);
    await balances(page);
    await page.goto("/app/launchpad/locks");
    await page.locator('main [data-testid="connect-wallet"]').first().click();
    const picker = page.getByTestId("wallet-picker");
    await expect(picker.getByTestId("sign-in-wallet-app")).toContainText("already show here");
    await expect(picker.getByTestId("open-in-wallet-primary")).toHaveCount(1);
    await expect(picker.getByTestId("open-in-wallet-primary")).toHaveAttribute("href", /^https:\/\/phantom\.app\/ul\/browse\//);
    await expect(picker.getByTestId("phantom-connect")).toHaveText(/Add another/);
  });
});
