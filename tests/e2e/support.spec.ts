import { expect, test } from "@playwright/test";
import { signIn, sql } from "./helpers";

test("support: open a ticket, secrets refused, staff reply notifies, user closes", async ({ page, context, baseURL }) => {
  const headers = { Origin: baseURL! };
  const { address } = await signIn(page.request, context, baseURL!);
  const [{ id: userId }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]);
  const subject = `E2E swap issue ${Date.now()}`;

  await page.goto("/app/support");
  await expect(page.getByTestId("support-seed-warning")).toBeVisible();
  await page.getByTestId("support-new").click();
  await page.getByTestId("support-subject").fill(subject);
  await page.getByTestId("support-category").selectOption("trading");
  await page.getByTestId("support-body").fill("legal winner thank year wave sausage worth useful legal winner thank yellow");
  await page.getByTestId("support-submit").click();
  await expect(page.getByText(/seed phrase or private key, so it was not sent/)).toBeVisible();
  expect(await sql(`SELECT 1 FROM "SupportTicket" WHERE subject = $1`, [subject])).toHaveLength(0);

  await page.getByTestId("support-body").fill("My swap failed and the tokens did not arrive.");
  await page.getByTestId("support-submit").click();
  await expect(page.getByTestId("support-thread")).toBeVisible();
  await expect(page.getByTestId("support-messages")).toContainText("My swap failed");
  const [ticket] = await sql<{ id: string }>(`SELECT id FROM "SupportTicket" WHERE subject = $1`, [subject]);

  // Internal notes need staff.
  expect((await page.request.post(`/api/support/tickets/${ticket.id}`, { headers, data: { body: "note text", internal: true } })).status()).toBe(403);

  // A staff reply and an internal note (inserted directly): the owner sees the reply but never the note.
  await sql(`INSERT INTO "SupportMessage" (id, "ticketId", "fromStaff", internal, body) VALUES ('e2e_note_' || $1, $1, true, true, 'secret staff note')`, [ticket.id]);
  await sql(`INSERT INTO "SupportMessage" (id, "ticketId", "fromStaff", body) VALUES ('e2e_rep_' || $1, $1, true, 'Thanks, we are checking the transaction.')`, [ticket.id]);
  await page.reload();
  await expect(page.getByTestId("support-messages")).toContainText("we are checking");
  await expect(page.getByTestId("support-messages")).not.toContainText("secret staff note");

  await page.getByTestId("support-close").click();
  await expect(page.getByTestId("support-status")).toHaveText("Closed");
  expect((await page.request.post(`/api/support/tickets/${ticket.id}`, { headers, data: { body: "one more thing" } })).status()).toBe(409);
  const audits = await sql(`SELECT 1 FROM "AuditLog" WHERE "actorId" = $1 AND action IN ('support.ticket.opened','support.ticket.updated')`, [userId]);
  expect(audits.length).toBe(2);
});

test("support staff: queue, reply notifies the user", async ({ browser, baseURL }) => {
  const userCtx = await browser.newContext({ baseURL });
  const staffCtx = await browser.newContext({ baseURL });
  const headers = { Origin: baseURL! };
  const u = await signIn(userCtx.request, userCtx, baseURL!);
  const s = await signIn(staffCtx.request, staffCtx, baseURL!);
  const subject = `E2E staff ${Date.now()}`;
  const created = await (await userCtx.request.post("/api/support/tickets", { headers, data: { subject, category: "fees", body: "Where is my receipt?" } })).json();
  const [{ id: userId }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [u.address]);
  const [{ id: staffId }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [s.address]);
  expect((await staffCtx.request.get(`/api/support/tickets/${created.data.id}`)).status()).toBe(404);
  await sql(`INSERT INTO "AdminRole" (id, name, description) VALUES ('e2e_sup', 'E2E Support', 'test') ON CONFLICT (name) DO NOTHING`);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT 'e2e_sup_' || p, r.id, p FROM "AdminRole" r, unnest(ARRAY['admin.access','admin.users.view','admin.users.manage']) p WHERE r.name = 'E2E Support' ON CONFLICT DO NOTHING`);
  await sql(`UPDATE "User" SET "adminRoleId" = (SELECT id FROM "AdminRole" WHERE name = 'E2E Support') WHERE id = $1`, [staffId]);
  try {
    const page = await staffCtx.newPage();
    await page.goto("/app/admin?tab=support");
    await page.getByTestId("support-list").getByText(subject).click();
    await expect(page.getByTestId("support-thread")).toContainText("Where is my receipt?");
    await page.getByTestId("support-reply").fill("Your receipt is under Token Creator → Receipts.");
    await page.getByTestId("support-reply-send").click();
    await expect(page.getByTestId("support-messages")).toContainText("Token Creator");
    const [t] = await sql<{ status: string }>(`SELECT status FROM "SupportTicket" WHERE id = $1`, [created.data.id]);
    expect(t.status).toBe("waiting_user");
    const n = await sql(`SELECT 1 FROM "Notification" WHERE "userId" = $1 AND href LIKE $2`, [userId, `%${created.data.id}%`]);
    expect(n).toHaveLength(1);
  } finally {
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE id = $1`, [staffId]);
    await userCtx.close(); await staffCtx.close();
  }
});
