/** Wallet-based polls against Postgres: real ed25519 signatures, one vote per account and per wallet, window checks. */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";
import nacl from "tweetnacl";
import bs58 from "bs58";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ id: "", perms: ["admin.settings.manage"] as string[] }));
vi.mock("@/lib/server/session", () => {
  const ctx = () => ({ user: { id: who.id, status: "ACTIVE" }, permissions: who.perms });
  return {
    requireActiveUser: vi.fn(async () => ctx()), requireUser: vi.fn(async () => ctx()), getSession: vi.fn(async () => ctx()),
    requirePermission: vi.fn(async (p: string) => { if (!who.perms.includes(p)) { const { Errors } = await import("@/lib/server/api"); throw Errors.forbidden(); } return ctx(); }),
  };
});

describe.skipIf(!url)("community polls", async () => {
  const { db } = await import("@/lib/server/db");
  const admin = await import("@/app/api/admin/governance/route");
  const vote = await import("@/app/api/governance/[id]/vote/route");
  const list = await import("@/app/api/governance/route");
  const kp = Keypair.generate(), kp2 = Keypair.generate();
  const user = await db.user.create({ data: { wallets: { create: [{ address: kp.publicKey.toBase58(), verifiedAt: new Date() }, { address: kp2.publicKey.toBase58(), verifiedAt: new Date() }] } } });
  who.id = user.id;
  let pollId = "";
  afterAll(async () => { if (pollId) await db.govProposal.delete({ where: { id: pollId } }); await db.user.delete({ where: { id: user.id } }); });
  const json = (u: string, method: string, body?: object) => new NextRequest(`http://localhost${u}`, { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
  const sign = async (k: Keypair, option: number) => {
    const r = await (await vote.GET(json(`/api/governance/${pollId}/vote?option=${option}&wallet=${k.publicKey.toBase58()}`, "GET"), ctx(pollId))).json();
    return bs58.encode(nacl.sign.detached(new TextEncoder().encode(r.data.message), k.secretKey));
  };

  it("creates a poll and validates it", async () => {
    expect((await admin.POST(json("/api/admin/governance", "POST", { title: "Bad poll", description: "duplicate options here", options: ["A", "a"], startsAt: new Date(), endsAt: new Date(Date.now() + 3_600_000) }), { params: Promise.resolve({}) })).status).toBe(400);
    const r = await admin.POST(json("/api/admin/governance", "POST", { title: "Next feature?", description: "Pick what we build next.", options: ["Alerts", "Charts"], startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 3_600_000) }), { params: Promise.resolve({}) });
    expect(r.status).toBe(200);
    pollId = (await r.json()).data.item.id;
  });

  it("accepts one correctly signed vote and refuses forgeries and repeats", async () => {
    const forged = bs58.encode(nacl.sign.detached(new TextEncoder().encode("something else"), kp.secretKey));
    expect((await vote.POST(json(`/api/governance/${pollId}/vote`, "POST", { option: 1, wallet: kp.publicKey.toBase58(), signature: forged }), ctx(pollId))).status).toBe(400);
    // A signature for option 0 cannot be replayed as a vote for option 1.
    const sig0 = await sign(kp, 0);
    expect((await vote.POST(json(`/api/governance/${pollId}/vote`, "POST", { option: 1, wallet: kp.publicKey.toBase58(), signature: sig0 }), ctx(pollId))).status).toBe(400);
    expect((await vote.POST(json(`/api/governance/${pollId}/vote`, "POST", { option: 0, wallet: kp.publicKey.toBase58(), signature: sig0 }), ctx(pollId))).status).toBe(200);
    // Same account with its second wallet: still one vote per account.
    expect((await vote.POST(json(`/api/governance/${pollId}/vote`, "POST", { option: 1, wallet: kp2.publicKey.toBase58(), signature: await sign(kp2, 1) }), ctx(pollId))).status).toBe(409);
    // A wallet not linked to the account is refused.
    const stranger = Keypair.generate();
    expect((await vote.GET(json(`/api/governance/${pollId}/vote?option=0&wallet=${stranger.publicKey.toBase58()}`, "GET"), ctx(pollId))).status).toBe(403);
    const l = await (await list.GET(json("/api/governance", "GET"), { params: Promise.resolve({}) })).json();
    const mine = l.data.items.find((p: { id: string }) => p.id === pollId);
    expect(mine).toMatchObject({ tally: [1, 0], myVote: { option: 0 }, phase: "open" });
  });

  it("refuses votes after the poll is closed", async () => {
    expect((await admin.PATCH(json("/api/admin/governance", "PATCH", { id: pollId }), { params: Promise.resolve({}) })).status).toBe(200);
    await db.govVote.deleteMany({ where: { proposalId: pollId } });
    expect((await vote.POST(json(`/api/governance/${pollId}/vote`, "POST", { option: 0, wallet: kp.publicKey.toBase58(), signature: await sign(kp, 0) }), ctx(pollId))).status).toBe(409);
  });
});
