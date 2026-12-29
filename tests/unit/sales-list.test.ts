/**
 * BUG-056: the list of sales made one call plus six per sale. A Worker on the Free plan may make 50 outside calls per
 * request, so with nine sales the last ones lost their grade and one was graded as if its vault were empty.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/market/health", () => ({ markHealth: vi.fn() }));
vi.mock("@/lib/market/cache", () => ({ cached: (_k: string, _t: number, f: () => unknown) => f() }));

const { __setRpcSleep, __resetRpcStats } = await import("@/lib/server/rpc");
const { allSales, salePassport } = await import("@/lib/server/launchpad-room");
const { readSales } = await import("@/lib/server/launchpad-sale");
const { CONTRIBUTION_DISCRIMINATOR, LAUNCHPAD_PROGRAM_ID, SALE_DISCRIMINATOR, SALE_SIZE, tokenVaultPda } = await import("@/lib/launchpad/program");
__setRpcSleep(async () => {});

const LIMIT = 50;
const key = () => Keypair.generate().publicKey;
type Sale = { address: string; mint: string; data: Buffer };

/** A finalized sale: 0.03 of 0.05 SOL raised at one token unit per lamport, everything still to be claimed. */
function sale(n: number): Sale {
  const address = key(), mint = key(), d = Buffer.alloc(SALE_SIZE);
  let o = 0;
  const bytes = (b: Uint8Array | readonly number[]) => { d.set(b, o); o += b.length; };
  const u64 = (v: bigint) => { d.writeBigUInt64LE(v, o); o += 8; };
  bytes(SALE_DISCRIMINATOR); bytes(key().toBytes()); u64(1n); bytes(mint.toBytes()); bytes(key().toBytes()); bytes(key().toBytes());
  u64(1n); u64(1n); u64(20_000_000n); u64(50_000_000n); u64(1_000_000n); u64(5_000_000n);
  u64(BigInt(1_000 + n)); u64(BigInt(2_000 + n));
  d.writeUInt16LE(10_000, o); o += 2; u64(0n); u64(0n);
  u64(50_000_000n); u64(30_000_000n); d.writeUInt32LE(1, o); o += 4;
  d[o++] = 1; u64(3_000n); o += 2 + 3 + 32 + 1;
  u64(30_000_000n); u64(0n); u64(0n);
  expect(o).toBe(SALE_SIZE);
  return { address: address.toBase58(), mint: mint.toBase58(), data: d };
}

/** A chain with these sales. Like the platform, it refuses every call after the 50th of a request. */
function chain(sales: Sale[], failing: (method: string, params: unknown[]) => boolean = () => false) {
  let calls = 0;
  const acc = new Map<string, { raw?: Buffer; parsed?: unknown }>();
  for (const s of sales) {
    acc.set(s.address, { raw: s.data });
    acc.set(s.mint, { parsed: { type: "mint", info: { mintAuthority: null, freezeAuthority: null, supply: "50000000", decimals: 6 } } });
    acc.set(tokenVaultPda(new PublicKey(s.address)).toBase58(), { parsed: { type: "account", info: { tokenAmount: { amount: "50000000" } } } });
  }
  const view = (a: string) => {
    const x = acc.get(a);
    return x ? { owner: LAUNCHPAD_PROGRAM_ID, executable: false, data: x.raw ? [x.raw.toString("base64"), "base64"] : { parsed: x.parsed } } : null;
  };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (++calls > LIMIT) throw new Error("Too many subrequests.");
    const { method, params } = JSON.parse(String(init.body)) as { method: string; params: [never, never] };
    if (failing(method, params)) return new Response("busy", { status: 503 });
    const answer = (): unknown => {
      if (method === "getSlot") return 1;
      if (method === "getAccountInfo") return { value: view(params[0]) };
      if (method === "getMultipleAccounts") return { value: (params[0] as string[]).map(view) };
      if (method === "getTokenAccountBalance") return { value: (view(params[0]) as { data: { parsed: { info: { tokenAmount: unknown } } } }).data.parsed.info.tokenAmount };
      const { filters } = params[1] as { filters: ({ dataSize: number } | { memcmp: { bytes: string } })[] };
      if ("dataSize" in filters[0]) return sales.map((s) => ({ pubkey: s.address, account: { data: [s.data.toString("base64"), "base64"] } }));
      const c = Buffer.alloc(8 + 64 + 17);
      c.set(CONTRIBUTION_DISCRIMINATOR, 0); c.set(bs58.decode((filters[1] as { memcmp: { bytes: string } }).memcmp.bytes), 8); c.set(key().toBytes(), 40);
      c.writeBigUInt64LE(30_000_000n, 72);
      return [{ pubkey: key().toBase58(), account: { data: [c.toString("base64"), "base64"] } }];
    };
    return Response.json({ jsonrpc: "2.0", id: 1, result: answer() });
  }));
  return () => calls;
}

beforeEach(() => { process.env.SOLANA_RPC_DEVNET = "https://rpc.example.test/"; __resetRpcStats(); });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.SOLANA_RPC_DEVNET; });

describe("the list of sales", () => {
  it.each([9, 60])("grades every listed sale of %i within the calls one request may make", async (n) => {
    const calls = chain(Array.from({ length: n }, (_, i) => sale(i)));
    const items = await allSales("devnet");
    expect(items).toHaveLength(Math.min(n, 12));
    expect(items[0].startTs).toBe(1_000 + n - 1); // newest first
    expect(new Set(items.map((i) => i.score)).size).toBe(1);
    expect(items.every((i) => i.grade)).toBe(true);
    expect(calls()).toBeLessThanOrEqual(14);
  });

  it("gives a sale the same grade as its own page", async () => {
    const s = sale(1);
    chain([s]);
    const [item] = await allSales("devnet");
    const page = await salePassport("devnet", s.address);
    expect([item.grade, item.score]).toEqual([page!.grade, page!.score]);
    expect(page!.vaultTokens).toBe("50000000");
  });

  it("does not grade a vault it could not read as an empty one", async () => {
    const s = sale(1);
    chain([s], (method, params) => method === "getTokenAccountBalance" || (method === "getMultipleAccounts" && (params[0] as string[]).length === 2));
    await expect(salePassport("devnet", s.address)).rejects.toMatchObject({ code: "RPC_UNAVAILABLE" });
  });
});

it("reads many sales with one call per 100", async () => {
  const sales = Array.from({ length: 120 }, (_, i) => sale(i));
  const calls = chain(sales);
  const got = await readSales("devnet", [...sales.map((s) => s.address), key().toBase58()]);
  expect(got.size).toBe(120);
  expect(calls()).toBe(2);
});
