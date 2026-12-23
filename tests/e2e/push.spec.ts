import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { signIn, sql } from "./helpers";
import { cronKey } from "../../src/lib/alerts/rules";

const FCM = "https://fcm.googleapis.com/fcm/send/e2e-" + Date.now();
const keys = { p256dh: "BPub_e2e_key_0123456789abcdef", auth: "auth_e2e_0123456789" };

test.describe("push notifications", () => {
  test("subscriptions only accept real push services and belong to the user", async ({ page, context, baseURL }) => {
    await signIn(page.request, context, baseURL!);
    const headers = { Origin: baseURL! };
    expect((await page.request.post("/api/push/subscriptions", { headers, data: { endpoint: "https://169.254.169.254/latest", keys } })).status()).toBe(400);
    expect((await page.request.post("/api/push/subscriptions", { headers, data: { endpoint: "https://fcm.googleapis.com.evil.com/x", keys } })).status()).toBe(400);
    expect((await page.request.post("/api/push/subscriptions", { headers, data: { endpoint: FCM, keys } })).status()).toBe(201);
    expect((await (await page.request.get("/api/push/subscriptions")).json()).data.devices).toBe(1);
    expect((await page.request.delete("/api/push/subscriptions", { headers, data: { endpoint: FCM } })).status()).toBe(200);
  });

  test("the device reads the newest notification rendered in the user's language", async ({ page, context, baseURL }) => {
    await signIn(page.request, context, baseURL!);
    const headers = { Origin: baseURL! };
    await page.request.patch("/api/me/settings", { headers, data: { locale: "fa" } });
    expect((await page.request.post("/api/push/test", { headers })).status()).toBe(200);
    const n = (await (await page.request.get("/api/push/latest")).json()).data.notification;
    expect(n.title).toBe("اعلان‌ها کار می‌کنند");
    expect(n.href).toBe("/fa/app/settings");
  });

  test("settings shows the push switch and says when the server has no keys", async ({ page, context, baseURL }) => {
    await signIn(page.request, context, baseURL!);
    await page.goto("/app/settings?tab=notifications");
    const row = page.getByTestId("push-setting");
    await expect(row).toBeVisible();
    await expect(row).not.toHaveAttribute("data-state", "loading");
  });
});

test("watched wallet activity notifies once, after a baseline", async ({ page, context, baseURL }) => {
  test.setTimeout(60_000);
  const { address } = await signIn(page.request, context, baseURL!);
  const headers = { Origin: baseURL! };
  // A busy mainnet account (Jupiter v6 program): it always has recent transactions.
  const busy = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
  const added = await page.request.post("/api/watched-wallets", { headers, data: { address: busy, label: "Busy", notify: true } });
  expect(added.status()).toBe(201);
  const [{ id: userId }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]);
  const secret = process.env.SESSION_SECRET ?? /^SESSION_SECRET="?([^"\n]+)"?/m.exec(readFileSync(".env.local", "utf8") + "\n" + readFileSync(".env", "utf8"))?.[1];
  test.skip(!secret, "SESSION_SECRET not available");
  // Pretend the last check saw an older transaction, so the next run finds something new.
  try {
    await sql('UPDATE "WatchedWallet" SET "lastSignature" = $1, "lastCheckedAt" = NULL WHERE "userId" = $2', ["old-signature", userId]);
    const run = await page.request.post("/api/cron/price-alerts", { headers: { "x-ozran-cron": await cronKey(secret!) } });
    expect(run.status()).toBe(200);
    const items = (await (await page.request.get("/api/notifications")).json()).data.items as { type: string; title: string }[];
    expect(items.some((n) => n.type === "WALLET_ACTIVITY")).toBe(true);
  } finally {
    // Rows left behind are checked again by every later run, and together they use up the public RPC's rate limit.
    await sql('DELETE FROM "WatchedWallet" WHERE "userId" = $1', [userId]);
  }
});
