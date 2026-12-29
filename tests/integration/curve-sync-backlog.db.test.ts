/**
 * F-03: the curve indexer must not skip trades. With more new signatures than one run processes (a busy curve, or
 * the first sync of an old curve), every signature is still ingested, oldest first, over several runs, with no gap.
 * The RPC is faked with getSignaturesForAddress paging semantics (newest first, `before` / `until` / `limit`).
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";

const chain = vi.hoisted(() => ({ sigs: [] as string[], ingested: [] as string[], pages: 0 }));
vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_n: string, method: string, params: unknown[]) => {
    if (method === "getSignaturesForAddress") {
      chain.pages++;
      const o = params[1] as { limit: number; before?: string; until?: string };
      let list = chain.sigs; // newest first
      if (o.before) list = list.slice(list.indexOf(o.before) + 1);
      if (o.until) { const i = list.indexOf(o.until); if (i >= 0) list = list.slice(0, i); }
      return list.slice(0, o.limit).map((signature) => ({ signature, err: null }));
    }
    if (method === "getTransaction") { chain.ingested.push(params[0] as string); return null; }
    if (method === "getAccountInfo") return { value: null };
    throw new Error(`unexpected RPC call: ${method}`);
  }),
}));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("curve sync: no gaps in a backlog", async () => {
  const { db } = await import("@/lib/server/db");
  const { syncCurve } = await import("@/lib/server/curves");
  const ids: string[] = [];
  afterAll(async () => { await db.bondingCurve.deleteMany({ where: { id: { in: ids } } }); });

  async function curve(lastSignature: string | null) {
    const k = () => Keypair.generate().publicKey.toBase58();
    const row = await db.bondingCurve.create({ data: {
      address: k(), network: "devnet", mint: k(), creator: k(), platformTreasury: k(), decimals: 6, phase: "ACTIVE",
      virtualSol: "1", virtualToken: "1", vs: "1", vt: "1", realSol: "0", realToken: "1", curveSupply: "1", migrationTokens: "1",
      graduationSol: "1", migrationReserve: "1", platformFeeBps: 0, creatorFeeBps: 0, lpMode: "burn", lpLockSeconds: 0, lastSignature,
      protection: {}, startAt: new Date(), protectionEndAt: new Date(), createdAtChain: new Date(),
    } });
    ids.push(row.id);
    return row;
  }
  const read = (id: string) => db.bondingCurve.findUniqueOrThrow({ where: { id }, select: { id: true, address: true, lastSignature: true } });

  it("120 new signatures after the last one: all ingested over three runs, oldest first", async () => {
    // s0 is the last one already processed; s1..s120 are new (s120 newest).
    chain.sigs = Array.from({ length: 121 }, (_, i) => `s${120 - i}`);
    chain.ingested = [];
    const c = await curve("s0");
    expect(await syncCurve("devnet", await read(c.id), 50)).toBe(50);
    expect((await read(c.id)).lastSignature).toBe("s50");
    await syncCurve("devnet", await read(c.id), 50);
    expect(await syncCurve("devnet", await read(c.id), 50)).toBe(20);
    expect(chain.ingested).toEqual(Array.from({ length: 120 }, (_, i) => `s${i + 1}`));
    expect((await read(c.id)).lastSignature).toBe("s120");
    expect(await syncCurve("devnet", await read(c.id), 50)).toBe(0);
  });

  it("first sync of a curve with 2,500 signatures pages back and starts from the oldest", async () => {
    chain.sigs = Array.from({ length: 2500 }, (_, i) => `t${2500 - i}`);
    chain.ingested = [];
    chain.pages = 0;
    const c = await curve(null);
    expect(await syncCurve("devnet", await read(c.id), 50)).toBe(50);
    expect(chain.pages).toBe(3); // 1000 + 1000 + 500
    expect(chain.ingested[0]).toBe("t1");
    expect((await read(c.id)).lastSignature).toBe("t50");
  });
});
