import { expect, test } from "@playwright/test";
import { signIn, sql } from "./helpers";

test("revenue tab: periods, sources, add and void an expense", async ({ page, context, baseURL }) => {
  const { address } = await signIn(page.request, context, baseURL!);
  const [{ id: userId }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]);
  await sql(`INSERT INTO "AdminRole" (id, name, description) VALUES ('e2e_fin', 'E2E Finance', 'test') ON CONFLICT (name) DO NOTHING`);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT 'e2e_fin_' || p, r.id, p FROM "AdminRole" r, unnest(ARRAY['admin.access','admin.reports.view','admin.fees.manage']) p WHERE r.name = 'E2E Finance' ON CONFLICT DO NOTHING`);
  await sql(`UPDATE "User" SET "adminRoleId" = (SELECT id FROM "AdminRole" WHERE name = 'E2E Finance') WHERE id = $1`, [userId]);
  const marker = `E2E hosting ${Date.now()}`;
  try {
    await page.goto("/app/admin?tab=revenue");
    await expect(page.getByTestId("finance-panel")).toBeVisible();
    await page.getByTestId("revenue-period").getByRole("button", { name: "This month" }).click();
    await page.getByTestId("expense-add").click();
    await page.getByTestId("expense-desc").fill(marker);
    await page.getByTestId("expense-amount").fill("19.99");
    await page.getByTestId("expense-save").click();
    const row = page.getByTestId("expense-list").getByRole("row", { name: new RegExp(marker) });
    await expect(row).toContainText("$19.99");
    await row.getByRole("button", { name: "Void" }).click();
    await page.getByPlaceholder("Reason (at least 5 characters)").fill("e2e cleanup");
    await page.getByRole("dialog").getByRole("button", { name: "Void" }).click();
    await expect(row).toContainText("Voided");
    const [e] = await sql<{ voidReason: string }>(`SELECT "voidReason" FROM "Expense" WHERE description = $1`, [marker]);
    expect(e.voidReason).toBe("e2e cleanup");
  } finally {
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE id = $1`, [userId]);
  }
});

test("payments are found by receipt number or wallet, with value and refund, and real SOL is never added to test SOL (CR-13)", async ({ page, context, baseURL }) => {
  const { address } = await signIn(page.request, context, baseURL!);
  const [{ id: userId }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]);
  await sql(`INSERT INTO "AdminRole" (id, name, description) VALUES ('e2e_ledger', 'E2E Ledger', 'test') ON CONFLICT (name) DO NOTHING`);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT 'e2e_ledger_' || p, 'e2e_ledger', p FROM unnest(ARRAY['admin.access','admin.reports.view','admin.fees.manage','admin.users.view']) p ON CONFLICT DO NOTHING`);
  await sql(`UPDATE "User" SET "adminRoleId" = 'e2e_ledger' WHERE id = $1`, [userId]);
  const mark = `e2e_ledger_${Date.now()}`;
  const pay = async (network: string, lamports: string, usd: string | null) => (await sql<{ number: number; mainnetNumber: number | null }>(`INSERT INTO "FeeReceipt" (id, "feeKey", network, "userId", "payerWallet", treasury, lamports, signature, "paidAt", description, "solUsd", "usdValue")
    VALUES ($1, 'token_creation', $2::"Network", $3, $4, 'FeeWa11et1111111111111111111111111111111111', $5, $1, now(), 'Token creation', $6, $7) RETURNING number, "mainnetNumber"`, [`${mark}_${network}`, network, userId, address, lamports, usd && "190", usd]))[0];
  try {
    const real = `OZR-${String((await pay("mainnet", "50000000", "9.5")).mainnetNumber).padStart(6, "0")}`;
    const test = `TEST-${String((await pay("devnet", "70000000", null)).number).padStart(6, "0")}`;
    await sql(`INSERT INTO "FeeRefund" (id, "receiptId", signature, "fromWallet", "toWallet", lamports, reason, "refundedAt") VALUES ($1, $2, $1, 'a', 'b', 20000000, 'Paid twice', now())`, [`${mark}_back`, `${mark}_mainnet`]);

    await page.goto("/app/admin?tab=revenue");
    const ledger = page.getByTestId("ledger");
    const search = page.getByTestId("ledger-search");
    await search.fill("OZR-");
    await expect(ledger).toContainText("Enter the whole receipt number");
    await search.fill(address);
    const row = ledger.getByTestId("ledger-row");
    await expect(row).toHaveCount(1);
    for (const part of [real, "0.05 SOL", "$9.50"]) await expect(row).toContainText(part);
    await expect(ledger.getByTestId("refund-lines")).toContainText("0.02 SOL");
    await expect(ledger.getByTestId("ledger-sum")).toContainText(/Receipts: 1.*worth .?\$9\.50.? when paid.*0\.02 SOL.? paid back/);
    await expect(row.getByTestId("refund-open")).toBeVisible();
    await expect(ledger.getByRole("link", { name: "Export CSV" })).toHaveAttribute("href", new RegExp(`q=${address}&format=csv$`));
    // A test receipt is found from the Mainnet view too, and shown without a value in dollars.
    await search.fill(test);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("0.07 SOL");
    await expect(ledger).not.toContainText("$");

    await page.goto("/app/admin?tab=reports");
    await expect(page.getByTestId("report-network")).toHaveCount(0);
    const asked = page.waitForResponse((r) => r.url().includes("/api/admin/reports?kind=fees") && r.url().includes("network=mainnet"));
    await page.getByLabel("Report", { exact: true }).selectOption("fees");
    expect((await asked).ok()).toBe(true);
    await expect(page.getByTestId("report-network")).toHaveValue("mainnet");

    await page.goto(`/app/admin?tab=users&q=${address}`);
    await page.getByRole("row", { name: new RegExp(userId) }).click();
    const payments = page.getByTestId("user-payments");
    for (const part of [real, test, "0.05", "0.07", "on the test network"]) await expect(payments).toContainText(part);
  } finally {
    await sql(`DELETE FROM "FeeRefund" WHERE id = $1`, [`${mark}_back`]);
    await sql(`DELETE FROM "FeeReceipt" WHERE id = ANY($1)`, [[`${mark}_mainnet`, `${mark}_devnet`]]);
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE id = $1`, [userId]);
  }
});
