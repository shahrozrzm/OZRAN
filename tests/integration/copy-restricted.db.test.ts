/**
 * F-10: a RESTRICTED account (limited by an admin) must not start copying a wallet, raise a follow's sizing or turn
 * copy automation on. Turning things off stays open to it: stopping a follow, deleting it, stopping automation.
 * The session is mocked: requireUser returns the restricted user, requireActiveUser refuses it as the real one does.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";

const who = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/server/session", async () => {
  const { Errors } = await import("@/lib/server/api");
  const requireUser = vi.fn(async () => ({ user: { id: who.id, status: "RESTRICTED" } }));
  return { requireUser, requireActiveUser: vi.fn(async () => { await requireUser(); throw Errors.forbidden("Your account is restricted. Contact support."); }) };
});

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("copy trading: a restricted account can only stop things", async () => {
  const { db } = await import("@/lib/server/db");
  const follows = await import("@/app/api/copy-trade/follows/route");
  const follow = await import("@/app/api/copy-trade/follows/[id]/route");
  const automation = await import("@/app/api/copy-trade/automation/route");
  const users: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });
  const req = (path: string, method: string, body: object) =>
    new NextRequest(`http://localhost${path}`, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });

  it("refuses new follows, enabling or resizing a follow, and turning automation on", async () => {
    const user = await db.user.create({ data: { status: "RESTRICTED" } });
    users.push(user.id);
    who.id = user.id;
    const f = await db.copyFollow.create({ data: { userId: user.id, network: "devnet", address: Keypair.generate().publicKey.toBase58(), label: "leader", enabled: true } });
    const params = { params: Promise.resolve({ id: f.id }) };

    expect((await follows.POST(req("/api/copy-trade/follows", "POST", { network: "devnet", address: Keypair.generate().publicKey.toBase58() }), { params: Promise.resolve({}) })).status).toBe(403);
    expect((await automation.POST(req("/api/copy-trade/automation", "POST", { network: "devnet" }), { params: Promise.resolve({}) })).status).toBe(403);
    expect((await follow.PATCH(req(`/api/copy-trade/follows/${f.id}`, "PATCH", { enabled: true }), params)).status).toBe(403);
    expect((await follow.PATCH(req(`/api/copy-trade/follows/${f.id}`, "PATCH", { enabled: false, slippageBps: 300 }), params)).status).toBe(403);

    // Stopping is still allowed.
    expect((await follow.PATCH(req(`/api/copy-trade/follows/${f.id}`, "PATCH", { enabled: false }), params)).status).toBe(200);
    expect((await db.copyFollow.findUniqueOrThrow({ where: { id: f.id } })).enabled).toBe(false);
    expect((await follow.DELETE(req(`/api/copy-trade/follows/${f.id}`, "DELETE", {}), params)).status).toBe(200);
  });
});
