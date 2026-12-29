/**
 * Rules of the form "count first, then write" when one person's requests arrive in the same instant:
 * the last way to sign in is never removed (BUG-042), and "at most n" stays at most n (BUG-034).
 */
import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;
process.env.SESSION_SECRET ??= "test-only-not-a-real-secret-0123456789abcdef";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
vi.mock("@/lib/market", () => ({ getTokensByIds: vi.fn(async (ids: string[]) => ids.map((id) => ({ id, symbol: "TEST", priceUsd: 1 }))) }));
const who = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/server/session", () => {
  const ctx = async () => ({ user: { id: who.id, status: "ACTIVE" }, permissions: [] });
  return { requireUser: vi.fn(ctx), requireActiveUser: vi.fn(ctx), hasStaffAccess: vi.fn(async () => false) };
});

const address = () => Keypair.generate().publicKey.toBase58();
const send = (path: string, method: string, body?: unknown) =>
  new NextRequest(`http://localhost${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", origin: "http://localhost" } });
const ctx = (id = "") => ({ params: Promise.resolve({ id }) });
const AT_ONCE = 12;
const together = async (f: (i: number) => Promise<Response>) => (await Promise.all(Array.from({ length: AT_ONCE }, (_, i) => f(i)))).map((r) => r.status);

describe.skipIf(!url)("one person's requests in the same instant", async () => {
  const { db } = await import("@/lib/server/db");
  beforeEach(async () => { who.id = (await db.user.create({ data: { email: `at-once-${Date.now()}-${Math.random()}@example.invalid` } })).id; });
  afterEach(async () => {
    await db.vault.deleteMany({ where: { createdById: who.id } });
    await db.project.deleteMany({ where: { ownerId: who.id } });
    await db.user.delete({ where: { id: who.id } });
  });
  const wallet = (isDefault: boolean) => db.wallet.create({ data: { address: address(), userId: who.id, verifiedAt: new Date(), isDefault } });

  it("removing every wallet at once leaves one, and it is the default (BUG-042)", async () => {
    const { DELETE } = await import("@/app/api/me/wallets/[id]/route");
    for (let round = 0; round < 5; round++) {
      await db.wallet.deleteMany({ where: { userId: who.id } });
      const w = [await wallet(true), await wallet(false), await wallet(false)];
      const s = await Promise.all(w.map((x) => DELETE(send(`/api/me/wallets/${x.id}`, "DELETE"), ctx(x.id)).then((r) => r.status)));
      expect(s.sort()).toEqual([200, 200, 400]);
      expect(await db.wallet.findMany({ where: { userId: who.id }, select: { isDefault: true } })).toEqual([{ isDefault: true }]);
    }
  });

  it("with Google linked, the last wallet may go", async () => {
    const { DELETE } = await import("@/app/api/me/wallets/[id]/route");
    await db.account.create({ data: { userId: who.id, provider: "google", providerAccountId: `t-${who.id}` } });
    const w = await wallet(true);
    expect((await DELETE(send(`/api/me/wallets/${w.id}`, "DELETE"), ctx(w.id))).status).toBe(200);
    expect(await db.wallet.count({ where: { userId: who.id } })).toBe(0);
  });

  // Each: two places are left, twelve requests arrive.
  const limits: [string, () => Promise<{ fill: () => Promise<unknown>; ask: (i: number) => Promise<Response>; count: () => Promise<number>; max: number }>][] = [
    ["followed wallets", async () => {
      const { POST } = await import("@/app/api/copy-trade/follows/route");
      return { max: 25, fill: () => db.copyFollow.createMany({ data: Array.from({ length: 23 }, () => ({ userId: who.id, address: address(), label: "x", network: "devnet" })) }),
        ask: () => POST(send("/api/copy-trade/follows", "POST", { address: address(), network: "devnet", label: "x", sizing: "fixed", fixedLamports: "100000000", ratioBps: 1000, maxLamports: "1000000000", slippageBps: 100, copySells: true, enabled: true }), ctx()), count: () => db.copyFollow.count({ where: { userId: who.id } }) };
    }],
    ["tracked wallets", async () => {
      const { POST } = await import("@/app/api/watched-wallets/route");
      return { max: 50, fill: () => db.watchedWallet.createMany({ data: Array.from({ length: 48 }, () => ({ userId: who.id, address: address(), label: "x" })) }),
        ask: () => POST(send("/api/watched-wallets", "POST", { address: address(), label: "x" }), ctx()), count: () => db.watchedWallet.count({ where: { userId: who.id } }) };
    }],
    ["price alerts", async () => {
      const { POST } = await import("@/app/api/price-alerts/route");
      const assetId = "So11111111111111111111111111111111111111112";
      return { max: 25, fill: () => db.priceAlert.createMany({ data: Array.from({ length: 23 }, () => ({ userId: who.id, assetId, symbol: "TEST", direction: "ABOVE" as const, targetUsd: 5, basePrice: 1 })) }),
        ask: (i) => POST(send("/api/price-alerts", "POST", { assetId, targetUsd: 2 + i }), ctx()), count: () => db.priceAlert.count({ where: { userId: who.id, active: true } }) };
    }],
    ["watchlists", async () => {
      const { POST } = await import("@/app/api/watchlists/route");
      return { max: 20, fill: () => db.watchlist.createMany({ data: Array.from({ length: 18 }, (_, i) => ({ userId: who.id, name: `l${i}` })) }),
        ask: (i) => POST(send("/api/watchlists", "POST", { name: `new${i}` }), ctx()), count: () => db.watchlist.count({ where: { userId: who.id } }) };
    }],
    ["tokens in a watchlist", async () => {
      const { POST } = await import("@/app/api/watchlists/[id]/items/route");
      const list = await db.watchlist.create({ data: { userId: who.id, name: "full" } });
      return { max: 200, fill: () => db.watchlistItem.createMany({ data: Array.from({ length: 198 }, () => ({ watchlistId: list.id, assetId: address() })) }),
        ask: () => POST(send(`/api/watchlists/${list.id}/items`, "POST", { assetId: address() }), ctx(list.id)), count: () => db.watchlistItem.count({ where: { watchlistId: list.id } }) };
    }],
    ["webhook addresses", async () => {
      const { POST } = await import("@/app/api/me/webhooks/route");
      const { MAX_ENDPOINTS, SUBSCRIBABLE_EVENTS } = await import("@/lib/server/webhooks");
      const events = [SUBSCRIBABLE_EVENTS[0]];
      return { max: MAX_ENDPOINTS, fill: () => db.webhookEndpoint.createMany({ data: Array.from({ length: MAX_ENDPOINTS - 2 }, (_, i) => ({ userId: who.id, url: `https://example.com/${i}`, events })) }),
        ask: (i) => POST(send("/api/me/webhooks", "POST", { url: `https://example.com/new${i}`, events }), ctx()), count: () => db.webhookEndpoint.count({ where: { userId: who.id } }) };
    }],
    ["API keys", async () => {
      const { createApiKey, MAX_ACTIVE_KEYS } = await import("@/lib/server/api-keys");
      const make = (name: string) => createApiKey(who.id, { name, scopes: ["account:read"] });
      return { max: MAX_ACTIVE_KEYS, fill: async () => { for (let i = 0; i < MAX_ACTIVE_KEYS - 2; i++) await make(`k${i}`); },
        ask: (i) => make(`new${i}`).then(() => new Response(null, { status: 201 }), (e: { status: number }) => new Response(null, { status: e.status })), count: () => db.apiKey.count({ where: { userId: who.id } }) };
    }],
    ["projects", async () => {
      const { POST } = await import("@/app/api/projects/route");
      return { max: 20, fill: () => db.project.createMany({ data: Array.from({ length: 18 }, (_, i) => ({ ownerId: who.id, name: `p${i}`, slug: `at-once-${who.id}-${i}`, tokenName: "x", tokenSymbol: "X", network: "devnet" as const, description: "x" })) }),
        ask: (i) => POST(send("/api/projects", "POST", { name: `New ${i}`, tokenName: "New", tokenSymbol: "NEW", network: "devnet", description: "A description that is long enough for the rule of the form, with some more words." }), ctx()), count: () => db.project.count({ where: { ownerId: who.id } }) };
    }],
    ["open support tickets", async () => {
      const { POST } = await import("@/app/api/support/tickets/route");
      return { max: 5, fill: async () => { for (let i = 0; i < 3; i++) await db.supportTicket.create({ data: { userId: who.id, subject: "x", category: "other", priority: "normal" } }); },
        ask: () => POST(send("/api/support/tickets", "POST", { subject: "Question", category: "other", body: "This is only a question of a test." }), ctx()), count: () => db.supportTicket.count({ where: { userId: who.id } }) };
    }],
    ["vaults", async () => {
      const { POST } = await import("@/app/api/vaults/route");
      return { max: 25, fill: () => db.vault.createMany({ data: Array.from({ length: 23 }, () => ({ createdById: who.id, name: "x", kind: "PERSONAL" as const, custody: "WATCH_ONLY" as const, network: "devnet" as const, address: address() })) }),
        ask: () => POST(send("/api/vaults", "POST", { name: "x", kind: "PERSONAL", custody: "WATCH_ONLY", network: "devnet", address: address() }), ctx()), count: () => db.vault.count({ where: { createdById: who.id } }) };
    }],
  ];
  it.each(limits)("%s: never more than the limit (BUG-034)", async (_name, make) => {
    const { fill, ask, count, max } = await make();
    await fill();
    expect(await count()).toBe(max - 2);
    const s = await together(ask);
    expect(s.filter((x) => x < 300), s.join()).toHaveLength(2);
    expect(s.every((x) => x < 300 || x === 400 || x === 409), s.join()).toBe(true);
    expect(await count()).toBe(max);
  });
});
