/**
 * Treasury lock (owner-approved 2026-12-10). Fees may only go to PLATFORM_FEE_TREASURY or FEE_TREASURY_ALLOWLIST.
 * Production showed a Mainnet swap row still pointing at an old wallet; under the lock that row falls back to the
 * main treasury, and an admin can no longer type an arbitrary address.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/server/session", () => ({
  requirePermission: vi.fn(async () => ({ user: { id: who.id }, permissions: ["admin.fees.view", "admin.fees.manage"] })),
}));

const MAIN = "DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5";
const OLD = "Er6D2qSJnEwhyB93H8643j3Qd1Ayu3id8sQZcGyA4n4o";
const EXTRA = "ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK";

describe.skipIf(!url)("fee treasury lock", async () => {
  const { db } = await import("@/lib/server/db");
  const { getFee, allowedTreasuries } = await import("@/lib/server/fees");
  const fees = await import("@/app/api/admin/fees/route");
  const user = await db.user.create({ data: {} });
  who.id = user.id;
  const before = await db.platformFee.findMany({ where: { key: { startsWith: "trading_bps" } } });
  const env = { t: process.env.PLATFORM_FEE_TREASURY, a: process.env.FEE_TREASURY_ALLOWLIST };
  afterEach(() => {
    if (env.t === undefined) delete process.env.PLATFORM_FEE_TREASURY; else process.env.PLATFORM_FEE_TREASURY = env.t;
    if (env.a === undefined) delete process.env.FEE_TREASURY_ALLOWLIST; else process.env.FEE_TREASURY_ALLOWLIST = env.a;
  });
  afterAll(async () => {
    await db.platformFee.deleteMany({ where: { key: { startsWith: "trading_bps" } } });
    for (const r of before) await db.platformFee.create({ data: r });
    await db.user.delete({ where: { id: user.id } });
  });

  const put = (body: object) => fees.PUT(new NextRequest("http://localhost/api/admin/fees", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({}) });
  const row = (treasury: string | null) => db.platformFee.upsert({ where: { key: "trading_bps:mainnet" }, create: { key: "trading_bps:mainnet", network: "mainnet", bps: 30, treasury, enabled: true }, update: { bps: 30, treasury, enabled: true } });

  it("builds the allow-list from both variables, ignoring junk and duplicates", () => {
    expect(allowedTreasuries({ feeTreasury: MAIN, feeTreasuryAllowlist: ` ${EXTRA}, not-an-address,${MAIN}` })).toEqual([MAIN, EXTRA]);
    expect(allowedTreasuries({ feeTreasury: "", feeTreasuryAllowlist: "" })).toEqual([]);
  });

  it("refuses to save a treasury outside the lock, and accepts the main one or an allow-listed one", async () => {
    process.env.PLATFORM_FEE_TREASURY = MAIN;
    process.env.FEE_TREASURY_ALLOWLIST = EXTRA;
    await row(null); // start from a known row, whatever earlier local runs left behind
    const bad = await put({ fee: "trading_bps", network: "mainnet", amount: "30", treasury: OLD, enabled: true });
    expect(bad.status).toBe(400);
    expect((await db.platformFee.findUnique({ where: { key: "trading_bps:mainnet" } }))?.treasury ?? null).not.toBe(OLD);
    expect((await put({ fee: "trading_bps", network: "mainnet", amount: "30", treasury: MAIN, enabled: true })).status).toBe(200);
    expect((await put({ fee: "trading_bps", network: "mainnet", amount: "30", treasury: EXTRA, enabled: true })).status).toBe(200);
    expect((await put({ fee: "trading_bps", network: "mainnet", amount: "30", treasury: "", enabled: true })).status).toBe(200);
  });

  it("a stored row pointing outside the lock pays the main treasury instead", async () => {
    process.env.PLATFORM_FEE_TREASURY = MAIN;
    await row(OLD);
    const f = await getFee("trading_bps", "mainnet");
    expect(f).toMatchObject({ configured: true, bps: 30, treasury: MAIN, reason: "ok" });
  });

  it("keeps an allow-listed row treasury", async () => {
    process.env.PLATFORM_FEE_TREASURY = MAIN;
    process.env.FEE_TREASURY_ALLOWLIST = EXTRA;
    await row(EXTRA);
    expect((await getFee("trading_bps", "mainnet")).treasury).toBe(EXTRA);
  });

  it("is inactive when neither variable is set (local development)", async () => {
    delete process.env.PLATFORM_FEE_TREASURY;
    delete process.env.FEE_TREASURY_ALLOWLIST;
    await row(OLD);
    expect((await getFee("trading_bps", "mainnet")).treasury).toBe(OLD);
    expect((await put({ fee: "trading_bps", network: "mainnet", amount: "30", treasury: OLD, enabled: true })).status).toBe(200);
  });

  it("GET reports the allow-list to the admin panel", async () => {
    process.env.PLATFORM_FEE_TREASURY = MAIN;
    const res = await fees.GET(new NextRequest("http://localhost/api/admin/fees"), { params: Promise.resolve({}) });
    const body = await res.json() as { data: { allowedTreasuries: string[]; envTreasury: string } };
    expect(body.data).toMatchObject({ allowedTreasuries: [MAIN], envTreasury: MAIN });
  });
});
