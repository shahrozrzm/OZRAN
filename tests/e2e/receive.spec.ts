import { expect, test, type Page } from "@playwright/test";
import { create } from "qrcode";
import { signIn } from "./helpers";

const quiet = (page: Page) => page.route("**/api/rpc/**", (r) => {
  const q = r.request().postDataJSON();
  const one = (c: { id: unknown }) => ({ jsonrpc: "2.0", id: c.id, result: { context: { slot: 1 }, value: null } });
  return r.fulfill({ json: Array.isArray(q) ? q.map(one) : one(q) });
});
/** The drawing holds exactly the modules of a code for this text, on white and with a quiet zone. */
async function isCodeOf(page: Page, text: string) {
  const svg = page.getByTestId("receive-dialog").getByRole("img");
  await expect(svg).toBeVisible();
  const { modules: m } = create(text, { errorCorrectionLevel: "M" });
  let path = "";
  for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(y, x)) path += `M${x} ${y}h1v1h-1z`;
  expect(await svg.locator("path").getAttribute("d")).toBe(path);
  await expect(svg).toHaveAttribute("viewBox", `-3 -3 ${m.size + 6} ${m.size + 6}`);
}

test("the wallet menu shows the whole address to receive at, as a code and as text", async ({ page, context, request, baseURL }) => {
  const { address } = await signIn(request, context, baseURL!);
  await quiet(page);
  await page.goto("/app");
  if (await page.getByTestId("mobile-menu").isVisible()) await page.getByTestId("mobile-menu").click();
  await page.getByTestId("wallet-menu").filter({ visible: true }).first().click();
  await page.getByTestId("wallet-receive").click();
  const dialog = page.getByTestId("receive-dialog");
  await expect(page.getByTestId("receive-address")).toHaveText(address);
  await expect(dialog).toContainText("OZRAN shows Devnet now");
  await isCodeOf(page, address);
  const box = (await dialog.boundingBox())!, size = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height + 1);
});

test("a vault says on which network it exists; a watched address offers no deposit", async ({ page, context, request, baseURL }) => {
  const { address } = await signIn(request, context, baseURL!);
  await quiet(page);
  const [vault, multisig] = ["8qbHbw2BbbTHBW1sbeqakYXVKRQM8Ne7pLK7m6CVfeR", "CktRuQ2mttgRGkXJtyksdKHjUdc2C4TgDzyB98oEzy8"];
  let custody = "SQUADS_V4";
  await page.route("**/api/vaults/test-vault", (r) => r.fulfill({ json: { ok: true, data: {
    vault: { id: "test-vault", name: "Test vault", kind: "TREASURY", custody, network: "devnet", address: vault, multisig: custody === "SQUADS_V4" ? multisig : null, verifiedAt: null },
    myWallets: [address],
    onchain: custody === "SQUADS_V4" ? { threshold: 1, timeLock: 0, transactionIndex: "0", members: [{ key: address, mask: 7 }] } : null,
    holdings: { sol: 0, solValueUsd: null, totalValueUsd: null, holdings: [], pricing: "none" }, proposals: [], readAt: new Date().toISOString(),
  } } }));
  await page.goto("/app/vaults/test-vault");
  await page.getByTestId("vault-receive").click();
  // The vault itself, not the multisig account that controls it: coins sent there cannot be moved.
  await expect(page.getByTestId("receive-address")).toHaveText(vault);
  await expect(page.getByTestId("receive-dialog")).toContainText("exists only on Devnet");
  await isCodeOf(page, vault);
  custody = "WATCH_ONLY";
  await page.reload();
  await expect(page.locator("main")).toContainText("Test vault");
  await expect(page.getByTestId("vault-receive")).toHaveCount(0);
});

test("the portfolio offers it for each wallet", async ({ page, context, request, baseURL }) => {
  const { address } = await signIn(request, context, baseURL!);
  await quiet(page);
  await page.route("**/api/portfolio?*", (r) => r.fulfill({ json: { ok: true, data: { network: "devnet", wallets: [{ address, label: null, valueUsd: null, error: false }], positions: [], totals: { valueUsd: 0, change24hUsd: null, change24hPct: null }, errors: [], readAt: new Date().toISOString() } } }));
  await page.goto("/app/portfolio");
  await page.getByTestId("portfolio-receive").click();
  await expect(page.getByTestId("receive-address")).toHaveText(address);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("receive-dialog")).toHaveCount(0);
});
