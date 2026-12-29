/**
 * BUG-050: a vault belongs to an account through its wallets. The number on the overview, the list of vaults and the
 * people told about a new proposal must all follow the wallets linked now, not the ones known when the vault was added.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair, PublicKey } from "@solana/web3.js";

const who = vi.hoisted(() => ({ id: "", keys: [] as string[], real: null as unknown }));
vi.mock("@/lib/server/session", () => {
  const ctx = async () => ({ user: { id: who.id, status: "ACTIVE" }, permissions: [] });
  return { requireActiveUser: vi.fn(ctx), requireUser: vi.fn(ctx) };
});
vi.mock("@/lib/server/audit", () => ({ audit: vi.fn(async () => {}) }));
vi.mock("@/lib/server/vaults", async (orig) => ({ ...(await orig<typeof import("@/lib/server/vaults")>()), readProposalAction: vi.fn(async () => who.real) }));
vi.mock("@/lib/server/rpc", async (orig) => ({
  ...(await orig<typeof import("@/lib/server/rpc")>()),
  rpc: vi.fn(async () => ({ meta: { err: null }, transaction: { message: { accountKeys: who.keys.map((pubkey) => ({ pubkey, signer: true })) } } })),
}));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("vaults follow the wallets linked to the account", async () => {
  const { db } = await import("@/lib/server/db");
  const summary = await import("@/app/api/me/summary/route");
  const vaults = await import("@/app/api/vaults/route");
  const proposals = await import("@/app/api/vaults/[id]/proposals/route");
  const { proposalPda } = await import("@/lib/solana/squads");
  const made: string[] = [];
  afterAll(async () => {
    await db.transaction.deleteMany({ where: { userId: { in: made } } });
    await db.user.deleteMany({ where: { id: { in: made } } });
  });

  const key = () => Keypair.generate().publicKey.toBase58();
  const person = async (...addresses: string[]) => {
    const u = await db.user.create({ data: {} });
    made.push(u.id);
    for (const address of addresses) await db.wallet.create({ data: { userId: u.id, address, verifiedAt: new Date() } });
    return u.id;
  };
  const body = async (r: Response) => (await r.json()).data;
  const get = (path: string) => new NextRequest(`http://localhost${path}`);
  const seen = async (id: string) => {
    who.id = id;
    const none = { params: Promise.resolve({}) };
    return {
      count: (await body(await summary.GET(get("/api/me/summary"), none))).vaults,
      list: (await body(await vaults.GET(get("/api/vaults"), none))).vaults.length,
    };
  };

  it("counts what the list shows, and tells the owners of the member wallets about a proposal", async () => {
    const [wCreator, wLater, wGone, wTwo] = [key(), key(), key(), key()];
    const creator = await person(wCreator);
    const later = await person(); // links wLater after the vault was added
    const gone = await person(); // had wGone when the vault was added, unlinked since
    const multisig = key();
    const vault = await db.vault.create({ data: {
      name: "Team", kind: "PROJECT", custody: "SQUADS_V4", network: "devnet", multisig, address: key(), threshold: 1, createdById: creator,
      members: { create: [{ address: wCreator, userId: creator }, { address: wLater }, { address: wTwo }, { address: wGone, userId: gone }] },
    } });
    for (const address of [wLater, wTwo]) await db.wallet.create({ data: { userId: later, address, verifiedAt: new Date() } });

    expect(await seen(creator)).toEqual({ count: 1, list: 1 });
    expect(await seen(later)).toEqual({ count: 1, list: 1 });
    expect(await seen(gone)).toEqual({ count: 0, list: 0 });

    who.id = creator;
    who.keys = [wCreator, proposalPda(new PublicKey(multisig), 1n).toBase58()];
    const signature = `5${"a".repeat(86)}`, recipient = key();
    const send = (to = recipient) => proposals.POST(new NextRequest(`http://localhost/api/vaults/${vault.id}/proposals`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ signature, transactionIndex: "1", recipient: to, amount: "1000" }),
    }), { params: Promise.resolve({ id: vault.id }) });
    // BUG-080: only what the chain holds, and only from the wallet that created the proposal.
    const real = { action: { kind: "sol", to: recipient, amount: "1000" }, creator: wCreator, index: "1" };
    who.real = null;
    expect((await send()).status).toBe(400);
    who.real = { ...real, creator: wLater };
    expect((await send()).status).toBe(403);
    who.real = real;
    expect((await send(key())).status).toBe(400);
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200); // sent again: nobody is told twice
    const told = await db.notification.groupBy({ by: ["userId"], where: { userId: { in: made } }, _count: true });
    expect(told.map((x) => [x.userId, x._count])).toEqual([[later, 1]]); // once, although two of their wallets are members
  });
});
