import { expect, test } from "@playwright/test";
import { signIn, sql } from "./helpers";

/** A signature-shaped string that cannot exist on chain (random base58, 88 chars). */
const fakeSig = () => Array.from({ length: 88 }, () => "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"[Math.floor(Math.random() * 58)]).join("");

test.describe("Creator Studio and Transaction Center", () => {
  test("both pages ask a signed-out visitor to sign in, and their APIs refuse", async ({ page, request }) => {
    for (const path of ["/app/creator", "/app/transactions"]) {
      await page.goto(path);
      await expect(page.getByRole("link", { name: /sign in/i }).or(page.getByRole("button", { name: /sign in|connect/i })).first()).toBeVisible();
    }
    expect((await request.get("/api/me/creator")).status()).toBe(401);
    expect((await request.get("/api/me/transactions")).status()).toBe(401);
  });

  test("a new account sees empty states, not invented data", async ({ page, request, context, baseURL }) => {
    await signIn(request, context, baseURL!);
    await page.goto("/app/creator");
    await expect(page.getByTestId("creator-studio")).toBeVisible();
    await expect(page.getByText("Nothing launched yet")).toBeVisible();
    await expect(page.getByTestId("creator-summary")).toContainText("Tokens created");
    await page.goto("/app/transactions");
    await expect(page.getByTestId("tx-center")).toBeVisible();
    await expect(page.getByText("No transactions yet")).toBeVisible();
  });

  test("a recorded pending transaction shows its record, filters work, and the live check is labelled separately", async ({ page, request, context, baseURL }) => {
    const { address } = await signIn(request, context, baseURL!);
    const [u] = await sql<{ userId: string }>('SELECT "userId" FROM "Wallet" WHERE address = $1', [address]);
    const sig = fakeSig();
    await sql(`INSERT INTO "Transaction" (id, "userId", network, signature, kind, status, wallet, "feeLamports") VALUES ($1, $2, 'devnet', $3, 'vault_deposit', 'PENDING', $4, 5000)`, [`e2e_${Date.now()}`, u.userId, sig, address]);
    try {
      await page.goto("/app/transactions");
      const item = page.getByTestId("tx-item");
      await expect(item).toHaveCount(1);
      await expect(item).toHaveAttribute("data-status", "pending");
      await expect(item).toContainText("Pending");
      await expect(item).toContainText("0.000005 SOL");
      await expect(item.getByRole("link")).toHaveAttribute("href", new RegExp(sig));

      await page.getByTestId("tx-check").click();
      // The chain answer (not found, or network unreachable) is shown next to the record; the record stays "Pending".
      await expect(page.getByTestId("tx-live")).toContainText(/Live chain check: (not found on chain|could not reach the network)/);
      await expect(item).toHaveAttribute("data-status", "pending");

      await page.getByTestId("tx-filter-status").selectOption("failed");
      await expect(page.getByText("No matching transactions")).toBeVisible();
      await page.getByTestId("tx-filter-status").selectOption("all");
      await page.getByTestId("tx-filter-kind").selectOption("other");
      await expect(item).toHaveCount(1);
    } finally {
      await sql('DELETE FROM "Transaction" WHERE signature = $1', [sig]);
    }
  });

  test("pages fit a 360px phone and are translated", async ({ page, request, context, baseURL }) => {
    await signIn(request, context, baseURL!);
    await page.setViewportSize({ width: 360, height: 780 });
    for (const [path, loc, heading] of [["/app/creator", "fa", "استودیوی سازنده"], ["/app/transactions", "ar", "مركز المعاملات"], ["/app/transactions", "zh", "交易中心"]]) {
      await page.goto(`/${loc}${path}`);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    }
  });
});
