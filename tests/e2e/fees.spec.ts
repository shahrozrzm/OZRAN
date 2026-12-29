import { expect, test } from "@playwright/test";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { signIn, sql } from "./helpers";

// One test mutates the shared fee configuration, so run serially and always restore it.
test.describe.configure({ mode: "serial" });

const TREASURY = bs58.encode(nacl.sign.keyPair().publicKey);
const FEE = "10000000"; // 0.01 SOL (Devnet)

test("platform fee: admin sets it, users must consent to the exact amount, receipts and revenue are reported", async ({ page, request, context, baseURL }) => {
  const { address } = await signIn(page.request, context, baseURL!);
  const headers = { Origin: baseURL! };
  const [{ id: userId }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]);
  // Non-admins are refused.
  expect((await page.request.get("/api/admin/revenue")).status()).toBe(403);
  // Make this throwaway user a Super Admin for the test.
  await sql(`INSERT INTO "AdminRole" (id, name, description) VALUES ('e2e_role', 'E2E Finance', 'test') ON CONFLICT (name) DO NOTHING`);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT 'e2e_' || p, r.id, p FROM "AdminRole" r, unnest(ARRAY['admin.access','admin.fees.view','admin.fees.manage','admin.reports.view']) p WHERE r.name = 'E2E Finance' ON CONFLICT DO NOTHING`);
  await sql(`UPDATE "User" SET "adminRoleId" = (SELECT id FROM "AdminRole" WHERE name = 'E2E Finance') WHERE id = $1`, [userId]);
  const before = await sql(`SELECT * FROM "PlatformFee" WHERE key = 'token_creation:devnet'`);
  let creationId: string | null = null;
  try {
    const put = await page.request.put("/api/admin/fees", { headers, data: { fee: "token_creation", network: "devnet", amount: FEE, treasury: TREASURY, enabled: true } });
    expect(put.status()).toBe(200);

    // Public fees page shows the amount and the treasury anyone can audit.
    await page.goto("/fees");
    await expect(page.getByTestId("fee-token_creation-devnet")).toHaveText("0.01 SOL");
    await expect(page.getByTestId("treasury-devnet").filter({ hasText: TREASURY })).toBeVisible();

    // Prepare without agreeing to the fee (or with a stale amount) is refused and nothing is stored.
    const body = { network: "devnet", program: "SPL_TOKEN", wallet: address, name: "Fee Test", symbol: "FEET", decimals: 6, supply: "1000000000", revokeMint: false, revokeFreeze: false, immutableMeta: false };
    const noConsent = await page.request.post("/api/tokens/prepare", { headers, data: body });
    expect(noConsent.status()).toBe(409);
    expect((await noConsent.json()).error).toMatchObject({ code: "FEE_CHANGED", details: { lamports: FEE } });
    expect((await page.request.post("/api/tokens/prepare", { headers, data: { ...body, acceptedFeeLamports: "5000000" } })).status()).toBe(409);
    const ok = await page.request.post("/api/tokens/prepare", { headers, data: { ...body, acceptedFeeLamports: FEE } });
    expect(ok.status()).toBe(201);
    const prep = (await ok.json()).data;
    creationId = prep.creationId;
    expect(prep.fee).toEqual({ lamports: FEE, treasury: TREASURY });
    const [row] = await sql<{ feeAcceptedAt: Date | null; termsVersion: string | null; feeLamports: string }>(`SELECT "feeAcceptedAt", "termsVersion", "feeLamports"::text FROM "TokenCreation" WHERE id = $1`, [creationId]);
    expect(row.feeAcceptedAt).not.toBeNull();
    expect(row.termsVersion).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(row.feeLamports).toBe(FEE);

    // A verified payment (inserted here as the confirmation step would) appears in the user's receipts and the admin ledger.
    await sql(`INSERT INTO "FeeReceipt" (id, "feeKey", network, "userId", "payerWallet", treasury, lamports, signature, "paidAt", description, "creationId") VALUES ('e2e_receipt', 'token_creation', 'devnet', $1, $2, $3, $4, $5, now(), 'Token creation service: FEET (test)', $6)`,
      [userId, address, TREASURY, FEE, "5".repeat(87), creationId]);
    await page.goto("/app/receipts");
    await page.getByTestId("receipt-row").first().click();
    await expect(page).toHaveURL(/\/app\/receipts\/e2e_receipt$/, { timeout: 30_000 }); // says whether the click or the receipt itself is late (TEST-4)
    await expect(page.getByText("Receipt", { exact: true })).toBeVisible();
    await expect(page.getByText("0.01 SOL").first()).toBeVisible();
    await expect(page.getByText(TREASURY)).toBeVisible();

    const rev = (await (await page.request.get("/api/admin/revenue?network=devnet")).json()).data;
    expect(BigInt(rev.totalLamports)).toBeGreaterThanOrEqual(BigInt(FEE));
    expect(rev.items.some((r: { id: string }) => r.id === "e2e_receipt")).toBe(true);
    const csv = await page.request.get("/api/admin/revenue?network=devnet&format=csv");
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(await csv.text()).toContain(TREASURY);
    const hist = (await (await page.request.get("/api/admin/fees/history")).json()).data;
    expect(hist.items.some((h: { key: string }) => h.key === "token_creation:devnet")).toBe(true);

    // Another user cannot read this receipt.
    const other = await request.get("/api/fees/receipts/e2e_receipt", { headers: { Cookie: "" } });
    expect(other.status()).toBe(401);
  } finally {
    await sql(`DELETE FROM "FeeReceipt" WHERE id = 'e2e_receipt'`);
    if (creationId) await sql(`DELETE FROM "TokenCreation" WHERE id = $1`, [creationId]);
    await sql(`DELETE FROM "PlatformFee" WHERE key = 'token_creation:devnet'`);
    for (const r of before as { id: string; key: string; network: string | null; lamports: string | null; bps: number | null; treasury: string | null; enabled: boolean }[]) {
      await sql(`INSERT INTO "PlatformFee" (id, key, network, lamports, bps, treasury, enabled, "updatedAt") VALUES ($1,$2,$3::"Network",$4,$5,$6,$7,now())`, [r.id, r.key, r.network, r.lamports, r.bps, r.treasury, r.enabled]);
    }
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE id = $1`, [userId]);
  }
});
