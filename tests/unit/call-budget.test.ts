/**
 * BUG-096 (rest of BUG-056): a Worker on the Free plan may make 50 outside calls per request. The portfolio risk made up
 * to 120 (12 tokens) and the copy signals up to 160 (10 leaders); what came after the 50th was lost without a word.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/market/health", () => ({ markHealth: vi.fn() }));

const { __setRpcSleep, __resetRpcStats } = await import("@/lib/server/rpc");
const { followedSignals, __clearSignals, SIGNAL_CALLS } = await import("@/lib/copy-trade/signals");
const { analyzeToken } = await import("@/lib/trust/analyze");
const { __clearCache } = await import("@/lib/market/cache");
const { scoreBatches, withScores, portfolioRisk, SCORED_LIMIT, SCORE_BATCH } = await import("@/lib/intel/portfolio-risk");
const { NATIVE_MINT, TOKEN_PROGRAM_ID } = await import("@/lib/solana/constants");
const { CPMM } = await import("@/lib/solana/cpmm");
__setRpcSleep(async () => {});

const LIMIT = 50;
const key = () => Keypair.generate().publicKey.toBase58();
let calls = 0;
type Rpc = (method: string, params: [string, never]) => unknown;
/** Like the platform, refuses every call after the 50th of a request. */
function network(answer: Rpc, http: (url: string) => unknown = () => []) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (++calls > LIMIT) throw new Error("Too many subrequests.");
    if (!init?.body) return Response.json(http(String(url)));
    const { method, params } = JSON.parse(String(init.body)) as { method: string; params: [string, never] };
    const result = answer(method, params);
    return result === undefined ? new Response("busy", { status: 503 }) : Response.json({ jsonrpc: "2.0", id: 1, result });
  }));
}
beforeEach(() => {
  calls = 0; __clearSignals(); __clearCache(); __resetRpcStats();
  for (const n of ["DEVNET", "MAINNET"]) process.env[`SOLANA_RPC_${n}`] = "https://rpc.example.test/";
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.SOLANA_RPC_DEVNET; delete process.env.SOLANA_RPC_MAINNET; });

describe("copy signals", () => {
  const MINT = key();
  const buy = (leader: string, at: number) => ({
    blockTime: at,
    meta: { err: null, fee: 5000, preBalances: [2_000_000_000], postBalances: [999_995_000], preTokenBalances: [], postTokenBalances: [{ accountIndex: 1, mint: MINT, owner: leader, uiTokenAmount: { amount: "1000", decimals: 0 } }] },
    transaction: { message: { accountKeys: [{ pubkey: leader }] } },
  });
  /** Every leader made 15 swaps; leader i's n-th newest at 10_000 - n * 100 - i. */
  const chain = (leaders: string[], fail: (method: string, first: string) => boolean = () => false): Rpc => (method, [first]) => {
    if (fail(method, first)) return undefined;
    if (method === "getSignaturesForAddress") return Array.from({ length: 15 }, (_, n) => ({ signature: `${leaders.indexOf(first)}:${n}`, err: null, blockTime: 10_000 - n * 100 - leaders.indexOf(first) }));
    const [i, n] = first.split(":").map(Number);
    return buy(leaders[i], 10_000 - n * 100 - i);
  };
  const count = (m: Map<string, unknown[]>) => [...m.values()].reduce((a, l) => a + l.length, 0);

  it.each([10, 25])("reads the newest trades of %i leaders first and completes the list with the next refreshes", async (n) => {
    const leaders = Array.from({ length: n }, key);
    network(chain(leaders));
    const first = await followedSignals("devnet", leaders);
    expect(calls).toBe(SIGNAL_CALLS);
    expect(first.partial).toBe(true);
    expect(count(first.signals)).toBe(SIGNAL_CALLS - n);
    expect(first.signals.get(leaders[0])![0].signature).toBe("0:0");
    let last = first;
    for (let i = 0; i < 40 && last.partial; i++) { calls = 0; last = await followedSignals("devnet", leaders); expect(calls).toBeLessThanOrEqual(SIGNAL_CALLS); }
    expect(last.partial).toBe(false);
    expect(count(last.signals)).toBe(15 * n);
    calls = 0;
    await followedSignals("devnet", leaders);
    expect(calls).toBe(n); // nothing is read twice
  });

  it("says so when one leader could not be read, and fails when none could", async () => {
    const leaders = [key(), key()];
    network(chain(leaders, (_m, first) => first === leaders[1]));
    const r = await followedSignals("devnet", leaders);
    expect([r.partial, r.signals.get(leaders[0])!.length, r.signals.get(leaders[1])!.length]).toEqual([true, 15, 0]);
    __resetRpcStats(); calls = 0;
    network(() => undefined);
    await expect(followedSignals("devnet", leaders)).rejects.toMatchObject({ code: "RPC_UNAVAILABLE" });
  });
});

describe("portfolio risk", () => {
  const held = (n: number) => Array.from({ length: n }, (_, i) => ({ mint: key(), symbol: `T${i}`, valueUsd: i + 1 }));

  it("asks for the largest priced tokens in small portions, never for SOL", () => {
    const ps = [...held(20), { mint: NATIVE_MINT, symbol: "SOL", valueUsd: 999 }, { mint: key(), symbol: "NOPRICE", valueUsd: null }];
    const b = scoreBatches(ps);
    expect(b.every((x) => x.length <= SCORE_BATCH)).toBe(true);
    expect(b.flat()).toEqual(ps.slice(0, 20).reverse().slice(0, SCORED_LIMIT).map((p) => p.mint));
    expect(scoreBatches([])).toEqual([]);
  });

  it("puts the scores back on the holdings and leaves the rest unscored", () => {
    const ps = held(2);
    const r = withScores(ps, [{ mint: ps[1].mint, score: 80, riskClass: "lower", complete: true }]);
    expect(r.map((p) => p.score)).toEqual([80, null]);
    expect(portfolioRisk(r).weightedScore).toBe(80);
  });

  it("one portion stays within the calls of a request, with every optional read", async () => {
    const mints = Array.from({ length: SCORE_BATCH }, key);
    const pool = Buffer.alloc(637);
    network((method) => {
      if (method === "getAccountInfo") return { value: { owner: TOKEN_PROGRAM_ID, data: { parsed: { type: "mint", info: { mintAuthority: null, freezeAuthority: null, decimals: 6, supply: "1000", isInitialized: true } } } } };
      if (method === "getTokenLargestAccounts") return { value: [{ address: key(), amount: "10" }] };
      if (method === "getMultipleAccounts") return { value: [{ owner: CPMM.mainnet.programId.toBase58(), data: [pool.toString("base64"), "base64"], parsed: null }] };
      if (method === "getSignaturesForAddress") return [{ signature: "s", blockTime: 1 }];
      if (method === "getTokenSupply") return { value: { amount: "0" } };
      return { transaction: { message: { accountKeys: [{ pubkey: key(), signer: true }] } } };
    }, (url) => (url.includes("dexscreener") ? [{ chainId: "solana", dexId: "raydium", pairAddress: key(), url: "https://x.test", baseToken: { address: mints[0], symbol: "A", name: "A" }, quoteToken: { address: NATIVE_MINT, symbol: "SOL", name: "SOL" }, liquidity: { usd: 5 }, priceUsd: "1" }] : []));
    const r = await Promise.all(mints.map((m) => analyzeToken(m, "mainnet")));
    expect(r.every((x) => x.creator)).toBe(true);
    expect(calls).toBeGreaterThan(SCORE_BATCH * 6);
    expect(calls).toBeLessThanOrEqual(LIMIT - 10);
  });
});
