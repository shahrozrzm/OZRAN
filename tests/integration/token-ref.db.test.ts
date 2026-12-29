/**
 * The token page and its APIs accept the database id or the mint address, and only ever match the caller's own token.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";
import { NextRequest } from "next/server";

const who = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/server/session", () => ({ requireUser: vi.fn(async () => ({ user: { id: who.id, status: "ACTIVE" } })) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("token lookup by id or mint", async () => {
  const { db } = await import("@/lib/server/db");
  const { GET } = await import("@/app/api/tokens/[id]/route");
  const users: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });
  const get = (ref: string) => GET(new NextRequest(`http://localhost/api/tokens/${ref}`), { params: Promise.resolve({ id: ref }) });

  it("finds the caller's token by id and by mint, never someone else's", async () => {
    const [me, other] = await Promise.all([db.user.create({ data: {} }), db.user.create({ data: {} })]);
    users.push(me.id, other.id);
    const mint = Keypair.generate().publicKey.toBase58();
    const t = await db.token.create({ data: { mint, network: "devnet", program: "SPL_TOKEN", decimals: 6, name: "T", symbol: "T", creatorId: me.id, creatorWallet: mint, createSignature: `sig-${mint}`, verifiedAt: new Date() } });
    who.id = me.id;
    expect((await (await get(t.id)).json()).data.token.mint).toBe(mint);
    expect((await (await get(mint)).json()).data.token.id).toBe(t.id);
    who.id = other.id;
    expect((await get(mint)).status).toBe(404);
    expect((await get(t.id)).status).toBe(404);
  });
});
