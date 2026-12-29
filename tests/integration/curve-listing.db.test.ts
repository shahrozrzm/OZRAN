/**
 * LP-2 (owner decision 2026-12-12): a curve whose platform fee goes to an address that is not an OZRAN treasury is
 * not listed, ranked or sponsored by OZRAN. Its own page still works and says why. Against the real Postgres schema.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const k = () => Keypair.generate().publicKey.toBase58();
const OZRAN = k();
const OTHER = k();

describe.skipIf(!url)("curve listing and the platform treasury (real database)", async () => {
  const saved = { t: process.env.PLATFORM_FEE_TREASURY, a: process.env.FEE_TREASURY_ALLOWLIST };
  process.env.PLATFORM_FEE_TREASURY = OZRAN;
  process.env.FEE_TREASURY_ALLOWLIST = "";
  const { db } = await import("@/lib/server/db");
  const { rankItems, sponsored, isListable, curveJson } = await import("@/lib/server/curve-views");

  const now = new Date();
  const base = (address: string, platformTreasury: string) => ({
    address, network: "devnet" as const, mint: k(), creator: k(), platformTreasury, tokenName: "T", tokenSymbol: "T",
    virtualSol: 1, virtualToken: 1, vs: 1, vt: 1, realSol: 0, realToken: 1, curveSupply: 1, migrationTokens: 1, graduationSol: 100,
    migrationReserve: 0, platformFeeBps: 100, creatorFeeBps: 50, protection: {}, startAt: now, protectionEndAt: now, lpMode: "burn", createdAtChain: now,
  });
  const ours = await db.bondingCurve.create({ data: base(k(), OZRAN) });
  const theirs = await db.bondingCurve.create({ data: base(k(), OTHER) });
  const placements = await Promise.all([ours, theirs].map((c) => db.sponsoredPlacement.create({
    data: { targetType: "curve", targetId: c.address, network: "devnet", startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 3_600_000) },
  })));

  afterAll(async () => {
    await db.sponsoredPlacement.deleteMany({ where: { id: { in: placements.map((p) => p.id) } } });
    await db.bondingCurve.deleteMany({ where: { id: { in: [ours.id, theirs.id] } } });
    process.env.PLATFORM_FEE_TREASURY = saved.t; process.env.FEE_TREASURY_ALLOWLIST = saved.a;
  });

  it("ranks only curves whose platform fee goes to an OZRAN treasury", async () => {
    const items = await rankItems("devnet", 86_400 + Math.floor(Math.random() * 1000)); // unique window: no cache hit
    const addrs = items.map((i) => i.address);
    expect(addrs).toContain(ours.address);
    expect(addrs).not.toContain(theirs.address);
  });

  it("never shows such a curve as sponsored", async () => {
    const s = (await sponsored("devnet")).map((c) => c.address);
    expect(s).toContain(ours.address);
    expect(s).not.toContain(theirs.address);
  });

  it("the curve itself stays readable and is marked as not an OZRAN treasury", () => {
    expect(curveJson(theirs).ozranTreasury).toBe(false);
    expect(curveJson(ours).ozranTreasury).toBe(true);
  });

  it("with no treasury configured (local development) nothing is hidden", () => {
    expect(isListable(OTHER, [])).toBe(true);
    expect(isListable(OTHER, [OZRAN])).toBe(false);
    expect(isListable(OZRAN, [OZRAN])).toBe(true);
  });
});
