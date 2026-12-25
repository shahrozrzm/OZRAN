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

test("a payment: the customer asks about it from the receipt, staff record a refund, the receipt shows it (CR-12)", async ({ browser, baseURL }) => {
  const [userCtx, staffCtx] = [await browser.newContext({ baseURL }), await browser.newContext({ baseURL })];
  const u = await signIn(userCtx.request, userCtx, baseURL!);
  const s = await signIn(staffCtx.request, staffCtx, baseURL!);
  const idOf = async (address: string) => (await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]))[0].id;
  const [userId, staffId, stamp] = [await idOf(u.address), await idOf(s.address), Date.now()];
  const receiptId = `e2e_rf_${stamp}`, roleId = `e2e_fin_${stamp}`, treasury = "DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5";
  const [{ number }] = await sql<{ number: number }>(`INSERT INTO "FeeReceipt" (id, "feeKey", network, "payerWallet", treasury, lamports, signature, "paidAt", description) VALUES ($1, 'token_creation', 'devnet', $2, $3, 50000000, $4, now() - interval '1 hour', 'Token creation') RETURNING number`, [receiptId, u.address, treasury, `sig-${stamp}`]);
  const no = `TEST-${String(number).padStart(6, "0")}`;
  await sql(`INSERT INTO "AdminRole" (id, name, description) VALUES ($1, $1, 'test')`, [roleId]);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT $1 || p, $1, p FROM unnest(ARRAY['admin.access','admin.users.view','admin.support.manage','admin.fees.view','admin.fees.manage']) p`, [roleId]);
  await sql(`UPDATE "User" SET "adminRoleId" = $2 WHERE id = $1`, [staffId, roleId]);
  try {
    // The contact page leads to the tickets; the receipt leads to a ticket about itself.
    const page = await userCtx.newPage();
    await page.goto("/contact");
    await expect(page.getByTestId("contact-ticket")).toHaveAttribute("href", "/app/support");
    await page.goto(`/app/receipts/${receiptId}`);
    await page.getByTestId("receipt-ask").click();
    await expect(page.getByTestId("support-receipt")).toHaveValue(receiptId);
    await expect(page.getByTestId("support-category")).toHaveValue("fees");
    await page.getByTestId("support-subject").fill("Charged twice");
    await page.getByTestId("support-body").fill("I paid two times for one token.");
    await page.getByTestId("support-submit").click();
    await expect(page.getByTestId("support-payment")).toContainText(no);
    const [{ id: ticketId }] = await sql<{ id: string }>(`SELECT id FROM "SupportTicket" WHERE "userId" = $1`, [userId]);

    const staff = await staffCtx.newPage();
    await staff.goto(`/app/admin?tab=support&ticket=${ticketId}`);
    await staff.getByTestId("refund-open").click();
    await expect(staff.getByRole("dialog")).toContainText(u.address);
    // The transaction itself is read from the network by the server (tests/integration/support-refunds.db.test.ts); here the answer is given.
    let sent: unknown;
    await staff.route("**/api/admin/refunds", async (r) => {
      sent = r.request().postDataJSON();
      await sql(`INSERT INTO "FeeRefund" (id, "receiptId", "ticketId", signature, "fromWallet", "toWallet", lamports, reason, "refundedAt") VALUES ($1, $1, $2, $3, $4, $5, 20000000, 'Second payment returned', now())`, [receiptId, ticketId, `ref-${stamp}`, treasury, u.address]);
      await r.fulfill({ json: { ok: true, data: { refund: { id: receiptId, lamports: "20000000" } } } });
    });
    await staff.getByTestId("refund-signature").fill("5".repeat(88));
    await staff.getByTestId("refund-reason").fill("Second payment returned");
    await staff.getByTestId("refund-save").click();
    await expect(staff.getByTestId("support-payment").getByTestId("refund-lines")).toContainText("0.02 SOL");
    expect(sent).toEqual({ receiptId, ticketId, signature: "5".repeat(88), reason: "Second payment returned" });

    await page.goto(`/app/receipts/${receiptId}`);
    await expect(page.getByTestId("refund-lines")).toContainText("Second payment returned");
  } finally {
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE id = $1`, [staffId]);
    await sql(`DELETE FROM "AdminRole" WHERE id = $1`, [roleId]);
    await sql(`DELETE FROM "FeeRefund" WHERE "receiptId" = $1`, [receiptId]);
    await sql(`DELETE FROM "FeeReceipt" WHERE id = $1`, [receiptId]);
    await userCtx.close(); await staffCtx.close();
  }
});
