/**
 * Copy bot stage A2: the Helius webhook. Checks the secret, stays off when automation is off, and runs the executor
 * only for users who follow a wallet named in the payload. Real Postgres schema; RPC mocked, no network.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";

vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_n: string, method: string) => {
    if (method === "getBalance") return { value: 1_000_000_000 };
    throw new Error(`unexpected RPC call in this test: ${method}`);
  }),
}));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const SECRET = "s".repeat(40);

describe.skipIf(!url)("copy-trading webhook", async () => {
  const { db } = await import("@/lib/server/db");
  const { POST } = await import("@/app/api/copy-trade/hook/route");
  const users: string[] = [];
  const saved = { s: process.env.HELIUS_WEBHOOK_SECRET, n: process.env.COPY_AUTOMATION_NETWORKS, k: process.env.SWIG_EXECUTOR_KEY };
  const exec = Keypair.generate();
  afterEach(() => {
    for (const [k, v] of [["HELIUS_WEBHOOK_SECRET", saved.s], ["COPY_AUTOMATION_NETWORKS", saved.n], ["SWIG_EXECUTOR_KEY", saved.k]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });
  const on = () => {
    process.env.HELIUS_WEBHOOK_SECRET = SECRET;
    process.env.COPY_AUTOMATION_NETWORKS = "devnet";
    process.env.SWIG_EXECUTOR_KEY = JSON.stringify(Array.from(exec.secretKey));
  };
  const call = (body: unknown, auth = SECRET, query = "?network=devnet") =>
    POST(new NextRequest(`http://localhost/api/copy-trade/hook${query}`, { method: "POST", body: JSON.stringify(body), headers: { authorization: auth, "content-type": "application/json", "x-forwarded-for": `10.9.${Math.floor(Math.random() * 250)}.1` } }));

  async function follower(leader: string) {
    const k = () => Keypair.generate().publicKey.toBase58();
    const user = await db.user.create({ data: {} });
    users.push(user.id);
    await db.copyFollow.create({ data: { userId: user.id, address: leader, label: "L", network: "devnet", fixedLamports: 5_000_000n, maxLamports: 20_000_000n } });
    // walletAddress is not the owner's vault PDA: a run stops it before any network call, which proves it ran.
    return db.copyAutomation.create({
      data: { userId: user.id, network: "devnet", kind: "VAULT", ownerWallet: k(), swigAddress: k(), walletAddress: k(), executor: exec.publicKey.toBase58(),
        dailyCapLamports: 50_000_000n, maxTradeLamports: 20_000_000n, enabled: true, enabledAt: new Date(), expiresAt: new Date(Date.now() + 86_400_000) },
    });
  }

  it("is off (404) without a strong secret", async () => {
    expect((await call([])).status).toBe(404);
    process.env.HELIUS_WEBHOOK_SECRET = "short";
    expect((await call([], "short")).status).toBe(404);
  });

  it("refuses a wrong or missing secret, and a missing network", async () => {
    on();
    expect((await call([], "wrong")).status).toBe(401);
    expect((await call([], "")).status).toBe(401);
    expect((await call([], SECRET, "")).status).toBe(400);
    expect((await call([], `Bearer ${SECRET}`)).status).toBe(200);
  });

  it("answers 200 and does nothing when automation is off for that network", async () => {
    on();
    delete process.env.COPY_AUTOMATION_NETWORKS;
    expect(await (await call([{ feePayer: exec.publicKey.toBase58() }])).json()).toMatchObject({ ok: true, data: { off: true } });
    on();
    expect(await (await call([], SECRET, "?network=mainnet")).json()).toMatchObject({ ok: true, data: { off: true } }); // mainnet refused in code
  });

  it("runs only the followers of a wallet named in the payload", async () => {
    on();
    const leader = Keypair.generate().publicKey.toBase58();
    const other = Keypair.generate().publicKey.toBase58();
    const mine = await follower(leader);
    const notMine = await follower(other);
    const r = await (await call([{ feePayer: leader, description: "anything; never trusted" }])).json();
    expect(r).toMatchObject({ ok: true, data: { matched: 1, result: { runs: [{ network: "devnet", automations: 1 }] } } });
    expect((await db.copyAutomation.findUniqueOrThrow({ where: { id: mine.id } })).lastError).toMatch(/^Stopped:/);
    expect(await db.copyAutomation.findUniqueOrThrow({ where: { id: notMine.id } })).toMatchObject({ enabled: true, lastRunAt: null });
  });

  it("does nothing for a payload that names no followed wallet", async () => {
    on();
    expect(await (await call([{ feePayer: Keypair.generate().publicKey.toBase58() }])).json()).toMatchObject({ ok: true, data: { matched: 0 } });
  });

  it("does not run while another run holds the network", async () => {
    on();
    const leader = Keypair.generate().publicKey.toBase58();
    const a = await follower(leader);
    await db.jobLease.create({ data: { name: "copy-automation:devnet", holder: "other-run", expiresAt: new Date(Date.now() + 60_000) } });
    try {
      const r = await (await call([{ feePayer: leader }])).json();
      expect(r.data.result.runs[0]).toMatchObject({ busy: true, automations: 0 });
      expect((await db.copyAutomation.findUniqueOrThrow({ where: { id: a.id } })).lastRunAt).toBeNull();
    } finally {
      await db.jobLease.deleteMany({ where: { name: "copy-automation:devnet", holder: "other-run" } });
    }
  });

  it("refuses a body over 1 MB even without Content-Length (chunked)", async () => {
    on();
    const chunk = new TextEncoder().encode(" ".repeat(64 * 1024));
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({ pull(c) { if (sent++ < 20) c.enqueue(chunk); else c.close(); } });
    const r = await POST(new NextRequest("http://localhost/api/copy-trade/hook?network=devnet", { method: "POST", body, duplex: "half", headers: { authorization: SECRET, "x-forwarded-for": "10.8.0.1" } } as ConstructorParameters<typeof NextRequest>[1]));
    expect(r.status).toBe(400);
    expect(sent).toBeLessThan(20); // stopped reading once past the limit
  });

  it("frees claims a stopped run left PENDING, without counting them as failures", async () => {
    on();
    const leader = Keypair.generate().publicKey.toBase58();
    const a = await follower(leader);
    const old = await db.copyExecution.create({ data: { automationId: a.id, leader, signalSignature: `cut-${a.id}`, mint: "M", lamports: 5_000_000n, createdAt: new Date(Date.now() - 11 * 60_000) } });
    const fresh = await db.copyExecution.create({ data: { automationId: a.id, leader, signalSignature: `live-${a.id}`, mint: "M", lamports: 5_000_000n } });
    await call([{ feePayer: leader }]);
    expect(await db.copyExecution.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({ status: "SKIPPED", reason: "interrupted" });
    expect((await db.copyExecution.findUniqueOrThrow({ where: { id: fresh.id } })).status).toBe("PENDING");
  });

});
