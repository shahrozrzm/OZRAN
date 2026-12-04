import { expect, test } from "@playwright/test";
import { signIn, sql } from "./helpers";

test("error reports are scrubbed, grouped and visible only to admins", async ({ page, context, baseURL }) => {
  const headers = { Origin: baseURL! };
  const marker = `E2E boom ${Date.now()}`;
  const wallet = "ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK";
  for (let i = 0; i < 2; i++) {
    const r = await page.request.post("/api/errors", { headers, data: { message: `${marker} for ${wallet} mail me@x.io`, path: "/en/app?token=abc" } });
    expect(r.status()).toBe(200);
  }
  const rows = await sql<{ id: string; message: string; path: string; count: number }>(`SELECT id, message, path, count FROM "ErrorEvent" WHERE message LIKE $1`, [`${marker}%`]);
  expect(rows).toHaveLength(1);
  expect(rows[0].count).toBe(2);
  expect(rows[0].message).not.toContain(wallet);
  expect(rows[0].message).not.toContain("me@x.io");
  expect(rows[0].path).toBe("/en/app");

  const { address } = await signIn(page.request, context, baseURL!);
  expect((await page.request.get("/api/admin/errors")).status()).toBe(403);
  const [{ id: userId }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]);
  await sql(`INSERT INTO "AdminRole" (id, name, description) VALUES ('e2e_err', 'E2E Errors', 'test') ON CONFLICT (name) DO NOTHING`);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT 'e2e_err_' || p, r.id, p FROM "AdminRole" r, unnest(ARRAY['admin.access','admin.audit.view']) p WHERE r.name = 'E2E Errors' ON CONFLICT DO NOTHING`);
  await sql(`UPDATE "User" SET "adminRoleId" = (SELECT id FROM "AdminRole" WHERE name = 'E2E Errors') WHERE id = $1`, [userId]);
  try {
    const list = await (await page.request.get("/api/admin/errors?status=open")).json();
    expect(list.data.items.some((i: { id: string }) => i.id === rows[0].id)).toBe(true);
    expect((await page.request.patch(`/api/admin/errors/${rows[0].id}`, { headers, data: { resolved: true } })).status()).toBe(200);
    const [after] = await sql<{ resolvedAt: Date | null }>(`SELECT "resolvedAt" FROM "ErrorEvent" WHERE id = $1`, [rows[0].id]);
    expect(after.resolvedAt).not.toBeNull();
    await page.goto("/app/admin?tab=errors");
    await expect(page.getByRole("button", { name: "Resolved", exact: true })).toBeVisible();
  } finally {
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE id = $1`, [userId]);
    await sql(`DELETE FROM "ErrorEvent" WHERE message LIKE $1`, [`${marker}%`]);
  }
});
