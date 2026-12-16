/**
 * F-09: a watch-only entry (anyone can add one, nothing verified) must not block the multisig's own members from
 * registering the Squads vault, and a duplicate watch-only address is a 409, not a 500. The chain read is mocked.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair, PublicKey } from "@solana/web3.js";

const who = vi.hoisted(() => ({ id: "", member: "" }));
vi.mock("@/lib/server/session", () => {
  const ctx = async () => ({ user: { id: who.id, status: "ACTIVE" }, permissions: [] });
  return { requireActiveUser: vi.fn(ctx), requireUser: vi.fn(ctx) };
});
vi.mock("@/lib/server/audit", () => ({ audit: vi.fn(async () => {}) }));
vi.mock("@/lib/server/vaults", async (orig) => ({
  ...(await orig<typeof import("@/lib/server/vaults")>()),
  readMultisig: vi.fn(async () => ({ threshold: 1, members: [{ key: who.member, mask: 7 }] })),
}));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("vault registration vs watch-only entries", async () => {
  const { db } = await import("@/lib/server/db");
  const { POST } = await import("@/app/api/vaults/route");
  const { pdas } = await import("@/lib/solana/squads");
  const made: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: made } } }); });
  const post = (body: object) => POST(new NextRequest("http://localhost/api/vaults", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({}) });

  it("a stranger's watch-only entry is replaced by the members' Squads registration; duplicates are 409", async () => {
    const multisig = Keypair.generate().publicKey.toBase58();
    const vaultPda = pdas(new PublicKey(multisig)).vault.toBase58();
    const stranger = await db.user.create({ data: {} });
    const member = await db.user.create({ data: {} });
    made.push(stranger.id, member.id);
    who.member = Keypair.generate().publicKey.toBase58();
    await db.wallet.create({ data: { userId: member.id, address: who.member, verifiedAt: new Date() } });

    who.id = stranger.id;
    expect((await post({ network: "devnet", name: "Watch", kind: "PERSONAL", custody: "WATCH_ONLY", address: vaultPda })).status).toBe(201);
    expect((await post({ network: "devnet", name: "Again", kind: "PERSONAL", custody: "WATCH_ONLY", address: vaultPda })).status).toBe(409);

    who.id = member.id;
    const r = await post({ network: "devnet", name: "Team", kind: "PROJECT", custody: "SQUADS_V4", multisig });
    expect(r.status).toBe(201);
    const v = await db.vault.findUniqueOrThrow({ where: { address_network: { address: vaultPda, network: "devnet" } } });
    expect({ custody: v.custody, createdById: v.createdById }).toEqual({ custody: "SQUADS_V4", createdById: member.id });
    // A second Squads registration is a real conflict.
    expect((await post({ network: "devnet", name: "Team2", kind: "PROJECT", custody: "SQUADS_V4", multisig })).status).toBe(409);
  });
});
