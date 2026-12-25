/**
 * Developer API keys, outbound webhooks and referral tracking, against the real Postgres schema.
 * The webhook receiver is a mocked fetch: nothing leaves the machine.
 */
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;
process.env.SESSION_SECRET ||= "test-session-secret-for-webhooks-000000";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
const who = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/server/session", async () => {
  const { Errors } = await import("@/lib/server/api");
  const ctx = async () => { if (!who.id) throw Errors.unauthorized(); return { user: { id: who.id, status: "ACTIVE" }, permissions: [] }; };
  return { requireUser: vi.fn(ctx), requireActiveUser: vi.fn(ctx) };
});
const jar = vi.hoisted(() => ({ ref: undefined as string | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (n === "ozran_ref" && jar.ref ? { value: jar.ref } : undefined) }) }));

const P = { params: Promise.resolve({}) };
const json = (path: string, method: string, body?: object, headers: Record<string, string> = {}) =>
  new NextRequest(`http://localhost${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { "content-type": "application/json", ...headers } });

describe.skipIf(!url)("developer API, webhooks and referrals", async () => {
  const { db } = await import("@/lib/server/db");
  const keysRoute = await import("@/app/api/me/api-keys/route");
  const keyRoute = await import("@/app/api/me/api-keys/[id]/route");
  const v1tx = await import("@/app/api/v1/me/transactions/route");
  const v1me = await import("@/app/api/v1/me/route");
  const hooks = await import("@/app/api/me/webhooks/route");
  const hook = await import("@/app/api/me/webhooks/[id]/route");
  const wh = await import("@/lib/server/webhooks");
  const refs = await import("@/lib/server/referrals");

  const alice = await db.user.create({ data: {} });
  const bob = await db.user.create({ data: {} });
  const users = [alice.id, bob.id];
  afterAll(async () => {
    await db.referral.deleteMany({ where: { OR: [{ referrerId: { in: users } }, { referredId: { in: users } }] } });
    await db.transaction.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });
  beforeEach(() => { who.id = alice.id; });

  describe("API keys", () => {
    it("creates a key shown once, lists it without the secret, and enforces auth, scope, revocation and expiry", async () => {
      await db.transaction.create({ data: { userId: alice.id, network: "devnet", signature: `devapi_a_${Date.now()}`, kind: "swap", status: "CONFIRMED", wallet: "W" } });
      await db.transaction.create({ data: { userId: bob.id, network: "devnet", signature: `devapi_b_${Date.now()}`, kind: "swap", status: "CONFIRMED", wallet: "W" } });

      const res = await keysRoute.POST(json("/api/me/api-keys", "POST", { name: "script", scopes: ["transactions:read"] }), P);
      expect(res.status).toBe(201);
      const { key } = ((await res.json()) as { data: { key: { id: string; key: string } } }).data;
      expect(key.key).toMatch(/^ozr_/);
      const list = JSON.stringify(await (await keysRoute.GET(json("/api/me/api-keys", "GET"), P)).json());
      expect(list).not.toContain(key.key);
      expect(list).not.toContain("keyHash");

      const call = (auth?: string) => v1tx.GET(json("/api/v1/me/transactions", "GET", undefined, auth ? { authorization: auth } : {}), P);
      expect((await call()).status).toBe(401);
      expect((await call("Bearer ozr_" + "x".repeat(43))).status).toBe(401);
      const okRes = await call(`Bearer ${key.key}`);
      expect(okRes.status).toBe(200);
      const items = ((await okRes.json()) as { data: { items: { signature: string }[] } }).data.items;
      expect(items.some((i) => i.signature.startsWith("devapi_a_"))).toBe(true);
      expect(items.some((i) => i.signature.startsWith("devapi_b_"))).toBe(false);
      expect((await db.apiKey.findUniqueOrThrow({ where: { id: key.id } })).lastUsedAt).not.toBeNull();

      // Missing scope → 403. A session cookie alone never authenticates /api/v1.
      expect((await v1me.GET(json("/api/v1/me", "GET", undefined, { authorization: `Bearer ${key.key}` }), P)).status).toBe(403);
      expect((await v1me.GET(json("/api/v1/me", "GET", undefined, { cookie: "ozran_session=whatever" }), P)).status).toBe(401);

      // Another user cannot revoke it; the owner can, and it stops working at once.
      who.id = bob.id;
      expect((await keyRoute.DELETE(json(`/api/me/api-keys/${key.id}`, "DELETE"), { params: Promise.resolve({ id: key.id }) })).status).toBe(404);
      who.id = alice.id;
      expect((await keyRoute.DELETE(json(`/api/me/api-keys/${key.id}`, "DELETE"), { params: Promise.resolve({ id: key.id }) })).status).toBe(200);
      expect((await call(`Bearer ${key.key}`)).status).toBe(401);

      const exp = ((await (await keysRoute.POST(json("/api/me/api-keys", "POST", { name: "old", scopes: ["transactions:read"], expiresInDays: 1 }), P)).json()) as { data: { key: { id: string; key: string } } }).data.key;
      await db.apiKey.update({ where: { id: exp.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await call(`Bearer ${exp.key}`)).status).toBe(401);
    });

    it("rejects unknown scopes and caps active keys at 10", async () => {
      expect((await keysRoute.POST(json("/api/me/api-keys", "POST", { name: "x", scopes: ["trade:write"] }), P)).status).toBe(400);
      who.id = bob.id;
      for (let i = 0; i < 10; i++) expect((await keysRoute.POST(json("/api/me/api-keys", "POST", { name: `k${i}`, scopes: ["account:read"] }), P)).status).toBe(201);
      expect((await keysRoute.POST(json("/api/me/api-keys", "POST", { name: "k11", scopes: ["account:read"] }), P)).status).toBe(400);
    });
  });

  describe("webhooks", () => {
    it("refuses unsafe URLs and hides other users' endpoints", async () => {
      for (const u of ["http://example.org/h", "https://127.0.0.1/h", "https://localhost/h"]) {
        expect((await hooks.POST(json("/api/me/webhooks", "POST", { url: u, events: ["token.created"] }), P)).status).toBe(400);
      }
      const r = await hooks.POST(json("/api/me/webhooks", "POST", { url: "https://hooks.example.org/a", events: ["token.created"] }), P);
      const id = ((await r.json()) as { data: { endpoint: { id: string } } }).data.endpoint.id;
      who.id = bob.id;
      expect((await hook.DELETE(json(`/api/me/webhooks/${id}`, "DELETE"), { params: Promise.resolve({ id }) })).status).toBe(404);
    });

    it("queues an event once, signs deliveries, retries with backoff and switches off a failing endpoint", async () => {
      const r = await hooks.POST(json("/api/me/webhooks", "POST", { url: "https://hooks.example.org/b", events: ["token.created", "curve.migrated"] }), P);
      const { endpoint, secret } = ((await r.json()) as { data: { endpoint: { id: string; url: string }; secret: string } }).data;
      await db.webhookEndpoint.updateMany({ where: { userId: alice.id, id: { not: endpoint.id } }, data: { active: false } });

      expect(await wh.emitEvent(alice.id, "token.created", "token.created:devnet:MINT1", { mint: "MINT1" })).toBe(1);
      expect(await wh.emitEvent(alice.id, "token.created", "token.created:devnet:MINT1", { mint: "MINT1" })).toBe(0); // dedupe
      expect(await wh.emitEvent(bob.id, "token.created", "token.created:devnet:MINT2", {})).toBe(0); // bob has no endpoint

      // Only this test's own receiver: other test files share the database and may have deliveries of their own.
      const calls: { url: string; init: RequestInit }[] = [];
      let reply = 200;
      vi.stubGlobal("fetch", vi.fn(async (u: string, init: RequestInit) => { if (u === endpoint.url) calls.push({ url: u, init }); return new Response("ignored", { status: reply }); }));
      try {
        expect((await wh.deliverDue()).sent).toBeGreaterThanOrEqual(1);
        expect(calls).toHaveLength(1);
        const { init } = calls[0];
        expect(init.redirect).toBe("manual");
        const h = init.headers as Record<string, string>;
        expect(h["ozran-event"]).toBe("token.created");
        const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(h["ozran-signature"])!;
        expect(v1).toBe(createHmac("sha256", secret).update(`${t}.${init.body as string}`).digest("hex"));
        expect(JSON.parse(init.body as string)).toMatchObject({ id: "token.created:devnet:MINT1", type: "token.created", data: { mint: "MINT1" } });
        await wh.deliverDue();
        expect(calls).toHaveLength(1); // delivered → not sent again

        // A failing receiver: 6 attempts with backoff, then failed; a redirect counts as a failure.
        reply = 302;
        await wh.emitEvent(alice.id, "curve.migrated", "curve.migrated:devnet:C1", {});
        for (let i = 0; i < 6; i++) {
          await db.webhookDelivery.updateMany({ where: { eventId: "curve.migrated:devnet:C1" }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
          await wh.deliverDue();
          const d = await db.webhookDelivery.findFirstOrThrow({ where: { eventId: "curve.migrated:devnet:C1" } });
          expect(d.attempts).toBe(i + 1);
          if (i < 5) {
            expect(d.status).toBe("pending");
            expect(d.nextAttemptAt.getTime() - Date.now()).toBeGreaterThan(wh.BACKOFF_MS[i + 1] - 5_000);
          } else expect(d.status).toBe("failed");
          expect(d.lastError).toBe("Redirects are not followed");
        }
        expect((await db.webhookEndpoint.findUniqueOrThrow({ where: { id: endpoint.id } })).failureStreak).toBe(1);

        await db.webhookEndpoint.update({ where: { id: endpoint.id }, data: { failureStreak: wh.DISABLE_AFTER - 1 } });
        await wh.emitEvent(alice.id, "curve.migrated", "curve.migrated:devnet:C2", {});
        await db.webhookDelivery.updateMany({ where: { eventId: "curve.migrated:devnet:C2" }, data: { attempts: 5 } });
        await wh.deliverDue();
        const ep = await db.webhookEndpoint.findUniqueOrThrow({ where: { id: endpoint.id } });
        expect(ep.active).toBe(false);
        expect(ep.disabledReason).toMatch(/Switched off/);
        // Re-enabling clears the streak.
        await hook.PATCH(json(`/api/me/webhooks/${endpoint.id}`, "PATCH", { active: true }), { params: Promise.resolve({ id: endpoint.id }) });
        expect(await db.webhookEndpoint.findUniqueOrThrow({ where: { id: endpoint.id } })).toMatchObject({ active: true, failureStreak: 0, disabledReason: null });
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe("referrals", () => {
    it("records a valid code once, ignores self-referral and unknown codes, and shows counts only", async () => {
      const code = await refs.referralCodeFor(alice.id);
      expect(await refs.referralCodeFor(alice.id)).toBe(code);
      expect(await refs.attachReferral(alice.id, code)).toBeNull(); // self
      expect(await refs.attachReferral(bob.id, "ZZZZZZZZ")).toBeNull(); // unknown
      jar.ref = code.toLowerCase();
      expect(await refs.attachReferral(bob.id)).not.toBeNull(); // from the cookie
      expect(await refs.attachReferral(bob.id, code)).toBeNull(); // only once per account
      jar.ref = undefined;
      const s = await refs.referralSummary(alice.id);
      expect(s).toMatchObject({ code, total: 1, last30: 1 });
      expect(JSON.stringify(s)).not.toContain(bob.id);
    });
  });
});
