/**
 * F-08: two submits of one prepared token creation with different signatures (two tabs, a double click with a
 * re-signed transaction) must not both be accepted: the second would overwrite the first one's signature and mint
 * while the first is being verified. Exactly one wins; the other gets 409. The chain check is mocked.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

const who = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/server/session", () => ({ requireActiveUser: vi.fn(async () => ({ user: { id: who.id, status: "ACTIVE" } })) }));
vi.mock("@/lib/server/token-creations", () => ({ finalizeCreation: vi.fn(async (c: unknown) => c) }));
// Widen the window between the route's status read and its write (the duplicate-mint lookup sits in between), so both
// requests read PREPARED before either writes: the race happens every run, not by luck.
vi.mock("@/lib/server/db", async (orig) => {
  const actual = await orig<typeof import("@/lib/server/db")>();
  const real = actual.db;
  const token = { findUnique: async (a: Parameters<typeof real.token.findUnique>[0]) => { await new Promise((r) => setTimeout(r, 50)); return real.token.findUnique(a); } };
  return { ...actual, db: new Proxy(real, { get: (t, p) => (p === "token" ? token : Reflect.get(t, p)) }) };
});

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const sig = () => bs58.encode(Keypair.generate().secretKey);
const k = () => Keypair.generate().publicKey.toBase58();

describe.skipIf(!url)("token creation submit: one signature wins", async () => {
  const { db } = await import("@/lib/server/db");
  const { POST } = await import("@/app/api/tokens/creations/[id]/submit/route");
  const users: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });

  const submit = (id: string, signature: string, mint: string) => POST(
    new NextRequest(`http://localhost/api/tokens/creations/${id}/submit`, { method: "POST", body: JSON.stringify({ signature, mint }), headers: { "content-type": "application/json" } }),
    { params: Promise.resolve({ id }) },
  );

  async function prepared(mint: string | null = null) {
    const user = await db.user.create({ data: {} });
    users.push(user.id);
    who.id = user.id;
    const meta = await db.tokenMetadata.create({ data: { name: "Sub", symbol: "SUB" } });
    return db.tokenCreation.create({ data: {
      userId: user.id, network: "devnet", program: "SPL_TOKEN", wallet: k(), mint, decimals: 6, totalSupply: "1000000", initialMint: "1000000",
      feeLamports: 0n, metadataId: meta.id, status: "PREPARED",
    } });
  }

  it("concurrent submits with different signatures: one 200, one 409, and the stored pair is the winner's", async () => {
    const c = await prepared();
    const a = { signature: sig(), mint: k() }, b = { signature: sig(), mint: k() };
    const [ra, rb] = await Promise.all([submit(c.id, a.signature, a.mint), submit(c.id, b.signature, b.mint)]);
    expect([ra.status, rb.status].sort()).toEqual([200, 409]);
    const won = ra.status === 200 ? a : b;
    const row = await db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } });
    expect(row.status).toBe("SUBMITTED");
    expect({ signature: row.signature, mint: row.mint }).toEqual(won);
  });

  it("re-sending the same signature and mint is accepted (a retry), a different mint is not", async () => {
    const c = await prepared();
    const s = sig(), m = k();
    expect((await submit(c.id, s, m)).status).toBe(200);
    expect((await submit(c.id, s, m)).status).toBe(200);
    expect((await submit(c.id, s, k())).status).toBe(409);
    expect((await db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } })).mint).toBe(m);
  });

  it("BUG-005: a creation prepared with a mint accepts only that mint (the one the recovery job looks for)", async () => {
    const m = k();
    const c = await prepared(m);
    expect((await submit(c.id, sig(), k())).status).toBe(409);
    expect(await db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "PREPARED", mint: m, signature: null });
    const s = sig();
    expect((await submit(c.id, s, m)).status).toBe(200);
    expect(await db.tokenCreation.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "SUBMITTED", mint: m, signature: s });
  });
});
