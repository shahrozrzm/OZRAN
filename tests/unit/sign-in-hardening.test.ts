/**
 * BUG-109: a session ends 30 days after the sign-in, however often it is used.
 * BUG-110: a wallet or a Google account is linked only to the account that asked for it.
 * BUG-111: a Google identity does not enter an account through an email address that already has another Google identity.
 * Database, cookies and Google are stand-ins; the routes and the session code are the real ones.
 */
import { readFileSync } from "node:fs";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { securityHeaders } from "@/lib/security-headers";

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  jar: {} as Record<string, string>,
  session: null as Record<string, unknown> | null,
  challenge: null as Record<string, unknown> | null,
  account: null as Record<string, unknown> | null,
  holder: null as Record<string, unknown> | null,
  calls: [] as [string, Record<string, unknown>][],
}));
const did = (name: string) => h.calls.filter(([n]) => n === name).map(([, a]) => a);
vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: (f: unknown) => f }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (n: string) => (h.jar[n] ? { value: h.jar[n] } : undefined), set: () => {}, delete: () => {} }),
}));
vi.mock("@/lib/server/db", () => {
  const log = (name: string, out: unknown = {}) => async (a: Record<string, unknown>) => { h.calls.push([name, a]); return typeof out === "function" ? out(a) : out; };
  const db: Record<string, unknown> = {
    session: { findUnique: async () => h.session, findFirst: async () => null, update: log("session.update"), updateMany: log("session.end"), create: log("session.create") },
    walletSignature: { findUnique: async () => h.challenge, updateMany: async () => ({ count: 1 }), create: log("challenge.create") },
    wallet: { findUnique: async () => null, count: async () => 1, create: log("wallet.create") },
    account: { findUnique: async () => h.account, create: log("account.create") },
    user: { findUnique: async () => h.holder, update: log("user.update"), create: log("user.create", { id: "new" }) },
    loginEvent: { create: log("login"), count: async () => 0 },
    $transaction: async (x: unknown) => (typeof x === "function" ? x(db) : Promise.all(x as Promise<unknown>[])),
  };
  return { db };
});
vi.mock("@/lib/server/user-lock", async () => { const { db } = await import("@/lib/server/db"); return { withUserLock: (_: string, f: (tx: unknown) => unknown) => f(db) }; });
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: async () => {} }));
vi.mock("@/lib/server/write-limits", () => ({ withinLimit: async () => true }));
vi.mock("@/lib/server/audit", () => ({ audit: async () => {} }));
vi.mock("@/lib/server/referrals", () => ({ attachReferral: async () => {} }));
vi.mock("@/lib/server/notify", () => ({ notify: async (userId: string, type: string) => { h.calls.push(["notify", { userId, type }]); } }));

const { getSession, SESSION_TTL_MS } = await import("@/lib/server/session");
const DAY = 86_400_000;
const signedIn = (id: string, ageDays = 1): Row => ({
  id: "s", createdAt: new Date(Date.now() - ageDays * DAY), lastSeenAt: new Date(Date.now() - DAY), expiresAt: new Date(Date.now() + 20 * DAY), revokedAt: null,
  user: { id, status: "ACTIVE", email: null, wallets: [], adminRoleId: "r", adminRole: null },
});
beforeEach(() => { Object.assign(h, { jar: { ozran_session: "t" }, session: null, challenge: null, account: null, holder: null, calls: [] }); vi.unstubAllGlobals(); });

describe("session lifetime (BUG-109)", () => {
  it("is refused 30 days after the sign-in, even when the row says it is still open", async () => {
    expect(SESSION_TTL_MS).toBe(30 * DAY);
    h.session = signedIn("a", 31);
    expect(await getSession()).toBeNull();
  });
  it("is used but not extended before that", async () => {
    h.session = signedIn("a", 29);
    expect((await getSession())?.user.id).toBe("a");
    expect(Object.keys(did("session.update")[0].data as Row)).toEqual(["lastSeenAt"]);
  });
});

describe("linking a wallet (BUG-110)", async () => {
  const { POST: challenge } = await import("@/app/api/auth/wallet/challenge/route");
  const { POST: verify } = await import("@/app/api/auth/wallet/verify/route");
  const kp = nacl.sign.keyPair(), address = bs58.encode(kp.publicKey), nonce = "ab".repeat(16);
  const post = (fn: typeof verify, body: unknown) => fn(new NextRequest("http://localhost/api/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({}) });
  const signed = (purpose: string) => {
    h.challenge = { id: "c", address, nonce, message: "m", purpose, usedAt: null, expiresAt: new Date(Date.now() + 60_000) };
    return { address, nonce, signature: bs58.encode(nacl.sign.detached(new TextEncoder().encode("m"), kp.secretKey)) };
  };

  it("the request is kept for the account that made it, and needs one", async () => {
    expect((await post(challenge, { address, purpose: "link" })).status).toBe(401);
    h.session = signedIn("a");
    expect((await post(challenge, { address, purpose: "link" })).status).toBe(200);
    expect((did("challenge.create")[0].data as Row).purpose).toBe("link:a");
  });
  it("a signature that arrives in another account links nothing", async () => {
    h.session = signedIn("b");
    expect((await post(verify, signed("link:a"))).status).toBe(400);
    expect(did("wallet.create")).toEqual([]);
  });
  it("the same account gets the wallet and a security notice", async () => {
    h.session = signedIn("a");
    expect((await post(verify, signed("link:a"))).status).toBe(200);
    expect(did("wallet.create")[0].data).toMatchObject({ address, userId: "a" });
    expect(did("notify")).toEqual([{ userId: "a", type: "SECURITY_ALERT" }]);
  });
});

describe("Google (BUG-110, BUG-111)", async () => {
  const { GET } = await import("@/app/api/auth/google/callback/route");
  const call = async (stored: Row) => {
    h.jar.ozran_oauth = JSON.stringify({ state: "s", verifier: "v", next: "/app", ...stored });
    vi.stubGlobal("fetch", async (u: string) => Response.json(String(u).includes("/token") ? { access_token: "t" } : { sub: "new-sub", email: "Name@Example.com", email_verified: true }));
    const to = new URL((await GET(new NextRequest("http://localhost/api/auth/google/callback?code=c&state=s"))).headers.get("location")!);
    return to.pathname + to.search;
  };

  it("is linked only to the account that asked for it; every refusal is shown in the settings", async () => {
    h.session = signedIn("b");
    expect(await call({ mode: "link", account: "a" })).toBe("/app/settings?tab=account&error=oauth_state");
    h.account = { userId: "c", user: { status: "ACTIVE" } };
    expect(await call({ mode: "link", account: "b" })).toBe("/app/settings?tab=account&error=google_in_use");
    expect(did("account.create")).toEqual([]);
    h.account = null;
    expect(await call({ mode: "link", account: "b" })).toBe("/app/settings?tab=account&linked=google");
    expect(did("account.create")[0].data).toMatchObject({ userId: "b", providerAccountId: "new-sub" });
  });
  it("an address that already has another Google identity gives a new account without the address", async () => {
    h.holder = { id: "old", status: "ACTIVE", accounts: [{ id: "g" }] };
    expect(await call({ mode: "login" })).toBe("/app");
    expect(did("account.create")[0].data).toMatchObject({ userId: "new" });
    expect((did("user.create")[0].data as Row).email).toBeUndefined();
    expect((did("session.create")[0].data as Row).userId).toBe("new");
  });
  it("an address without one still finds its account; a suspended one stays closed", async () => {
    h.holder = { id: "old", status: "ACTIVE", accounts: [] };
    expect(await call({ mode: "login" })).toBe("/app");
    expect(did("account.create")[0].data).toMatchObject({ userId: "old" });
    h.holder = { id: "old", status: "SUSPENDED", accounts: [{ id: "g" }] };
    expect(await call({ mode: "login" })).toBe("/auth?error=suspended");
  });
});

describe("pages and windows", () => {
  it("a page that opened OZRAN gets no handle on it", () => {
    expect(securityHeaders(true).find((x) => x.key === "Cross-Origin-Opener-Policy")?.value).toBe("same-origin-allow-popups");
  });
  it("security.txt says where to report, on the site's own address", () => {
    const s = readFileSync("public/.well-known/security.txt", "utf8");
    expect(s).toMatch(/^Contact: https:\/\/ozran\.ir\/contact$/m);
    expect(s).toMatch(/^Expires: \d{4}-\d\d-\d\dT[\d:.]+Z$/m);
    expect(s).toMatch(/^Canonical: https:\/\/ozran\.ir\/\.well-known\/security\.txt$/m);
  });
});
