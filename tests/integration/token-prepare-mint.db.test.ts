/**
 * BUG-005: the page sends the new mint's address at prepare (before signing), and the server stores it, so the
 * recovery job can find the creation transaction on chain if the page is closed before it reports back. Pages opened
 * before this change send no mint and keep working.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";

const who = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/server/session", () => ({ requireActiveUser: vi.fn(async () => ({ user: { id: who.id, status: "ACTIVE" } })) }));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
vi.mock("@/lib/server/fees", () => ({ getFee: vi.fn(async () => ({ lamports: 0n, treasury: null })) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const k = () => Keypair.generate().publicKey.toBase58();

describe.skipIf(!url)("token prepare stores the mint", async () => {
  const { db } = await import("@/lib/server/db");
  const { POST } = await import("@/app/api/tokens/prepare/route");
  const users: string[] = [];
  afterAll(async () => {
    const metas = (await db.tokenCreation.findMany({ where: { userId: { in: users } }, select: { metadataId: true } })).map((c) => c.metadataId);
    await db.tokenCreation.deleteMany({ where: { userId: { in: users } } });
    await db.tokenMetadata.deleteMany({ where: { id: { in: metas } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });

  async function prepare(extra: Record<string, unknown>) {
    const user = await db.user.create({ data: {} });
    users.push(user.id);
    who.id = user.id;
    const wallet = k();
    await db.wallet.create({ data: { userId: user.id, address: wallet, verifiedAt: new Date() } });
    const body = { network: "devnet", program: "SPL_TOKEN", wallet, name: "Prep", symbol: "PREP", decimals: 6, supply: "1000000", revokeMint: false, revokeFreeze: false, immutableMeta: false, ...extra };
    return POST(new NextRequest("http://localhost/api/tokens/prepare", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", origin: "http://localhost" } }), { params: Promise.resolve({}) } as never);
  }

  it("stores the mint sent by the page", async () => {
    const mint = k();
    const res = await prepare({ mint });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(await db.tokenCreation.findUniqueOrThrow({ where: { id: data.creationId } })).toMatchObject({ status: "PREPARED", mint });
  });

  it("still accepts a page that sends no mint", async () => {
    const res = await prepare({});
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect((await db.tokenCreation.findUniqueOrThrow({ where: { id: data.creationId } })).mint).toBeNull();
  });

  it("rejects a mint that is not a valid address", async () => {
    expect((await prepare({ mint: "not-an-address" })).status).toBe(400);
  });
});
