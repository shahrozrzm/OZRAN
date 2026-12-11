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
