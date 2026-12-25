/**
 * BUG-039: a wallet sign-in finished in Safari is collected by the OZRAN app on the same phone's home screen. Someone
 * who only knows the link, or who sends it to another person, must not get a session. Real database, cookie jar mocked.
 */
import { existsSync, readFileSync } from "node:fs";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { appLinkId } from "@/lib/client/phantom-deeplink";

const h = vi.hoisted(() => ({ ip: "", cookies: [] as string[] }));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ "x-real-ip": h.ip, "user-agent": "test" })),
  cookies: vi.fn(async () => ({ get: () => undefined, set: (_n: string, v: string) => { h.cookies.push(v); }, delete: () => {} })),
}));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("sign-in handed over to the home-screen app", async () => {
  const { db } = await import("@/lib/server/db");
  const server = await import("@/lib/server/app-link");
  const { POST: challenge } = await import("@/app/api/auth/wallet/challenge/route");
  const { POST: verify } = await import("@/app/api/auth/wallet/verify/route");
  const { POST: claim } = await import("@/app/api/auth/app-link/route");
  const rl = await import("@/lib/server/rate-limit");
  const addresses: string[] = [];
  beforeEach(() => { h.cookies = []; rl.__resetRateLimits(); });
  afterAll(async () => {
    const ws = await db.wallet.findMany({ where: { address: { in: addresses } }, select: { userId: true } });
    await db.user.deleteMany({ where: { id: { in: ws.map((w) => w.userId) } } });
    await db.walletSignature.deleteMany({ where: { address: { in: addresses } } });
  });

  const net = () => `2001:db8:${[...nacl.randomBytes(4)].map((b) => b.toString(16)).join("").slice(0, 4)}:1`;
  async function post(fn: unknown, ip: string, body: unknown) {
    h.ip = ip;
    const r = await (fn as (q: Request, c: unknown) => Promise<Response>)(new Request("http://localhost/api/x", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify(body) }), { params: Promise.resolve({}) });
    return { status: r.status, data: (await r.json()).data };
  }
  /** What Safari does: the wallet signs, and the app's hash goes along. */
  async function signInSafari(ip: string, appLink?: string) {
    const kp = nacl.sign.keyPair(), address = bs58.encode(kp.publicKey);
    addresses.push(address);
    const c = await post(challenge, ip, { address });
    const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(c.data.message), kp.secretKey));
    const v = await post(verify, ip, { address, nonce: c.data.nonce, signature, appLink });
    expect(v.status).toBe(200);
    return { userId: v.data.userId as string, address };
  }
  const newSecret = () => bs58.encode(nacl.randomBytes(32));
  const sessions = (userId: string) => db.session.count({ where: { userId } });

  it("the app waits, then gets its own session, once", async () => {
    const secret = newSecret(), n = net();
    expect((await post(claim, `${n}::1`, { secret })).data).toEqual({ state: "waiting" });
    const { userId } = await signInSafari(`${n}:aaaa:bbbb:cccc:1`, appLinkId(secret));
    h.cookies = [];
    // The same phone with another privacy address of the same /64.
    expect((await post(claim, `${n}:1111:2222:3333:4`, { secret })).data).toEqual({ state: "ready" });
    expect(h.cookies).toHaveLength(1);
    expect(await sessions(userId)).toBe(2);
    expect((await post(claim, `${n}::1`, { secret })).data).toEqual({ state: "expired" });
    expect(h.cookies).toHaveLength(1);
  });

  it("two claims at the same moment give one session", async () => {
    const secret = newSecret(), ip = `${net()}::1`;
    const { userId } = await signInSafari(ip, appLinkId(secret));
    const out = await Promise.all([1, 2, 3].map(() => post(claim, ip, { secret })));
    expect(out.map((o) => o.data.state).sort()).toEqual(["expired", "expired", "ready"]);
    expect(await sessions(userId)).toBe(2);
  });

  it("from another network the owner of the secret gets nothing, and the record is used up", async () => {
    const secret = newSecret(), victim = `${net()}::1`;
    const { userId } = await signInSafari(victim, appLinkId(secret));
    h.cookies = [];
    expect((await post(claim, "203.0.113.50", { secret })).data).toEqual({ state: "network" });
    expect((await post(claim, victim, { secret })).data).toEqual({ state: "expired" });
    expect(h.cookies).toEqual([]);
    expect(await sessions(userId)).toBe(1);
    expect(await db.auditLog.count({ where: { action: "auth.app_link_refused", actorId: userId } })).toBe(1);
  });

  it("the hash from the address bar is not the secret", async () => {
    const secret = newSecret(), ip = `${net()}::1`, id = appLinkId(secret);
    await signInSafari(ip, id);
    expect([400, 422]).toContain((await post(claim, ip, { secret: id })).status);
    expect((await post(claim, ip, { secret: id.replace(/0/g, "z").slice(0, 44) })).data).toEqual({ state: "waiting" });
  });

  it("an old record and a suspended account give no session; an ordinary sign-in leaves no record", async () => {
    const ip = `${net()}::1`, old = newSecret(), suspended = newSecret();
    await signInSafari(ip, appLinkId(old));
    await db.walletSignature.update({ where: { nonce: `app:${server.appLinkId(old)}` }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const s = await signInSafari(ip, appLinkId(suspended));
    await db.user.update({ where: { id: s.userId }, data: { status: "SUSPENDED" } });
    h.cookies = [];
    expect((await post(claim, ip, { secret: old })).data).toEqual({ state: "expired" });
    expect((await post(claim, ip, { secret: suspended })).status).toBe(403);
    expect(h.cookies).toEqual([]);
    const plain = await signInSafari(ip);
    expect(await db.walletSignature.count({ where: { address: plain.address, purpose: "app" } })).toBe(0);
  });

  it("the app and the server make the same hash, and addresses compare by network", () => {
    const s = newSecret();
    expect(appLinkId(s)).toBe(server.appLinkId(s));
    expect(server.networkOf("203.0.113.5")).not.toBe(server.networkOf("203.0.113.6"));
    expect(server.networkOf("2001:db8:0:1::5")).toBe(server.networkOf("2001:0db8:0000:0001:ab:cd:ef:1"));
    expect(server.networkOf("2001:db8:0:1::5")).not.toBe(server.networkOf("2001:db8:0:2::5"));
  });
});
