/**
 * Wallet scanner: transaction classification from the scanned wallet's point of view, holdings and pricing (Devnet
 * never priced; a failed price provider says so instead of showing zeros), NFT detection, and activity paging.
 * The RPC and price providers are mocked: no network calls.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";

vi.mock("server-only", () => ({}));
const calls = vi.hoisted(() => ({ rpc: vi.fn(), prices: vi.fn(), jup: vi.fn() }));
vi.mock("@/lib/server/rpc", () => ({ rpc: calls.rpc }));
vi.mock("@/lib/market", () => ({ getPrices: calls.prices }));
vi.mock("@/lib/market/providers/jupiter", () => ({ jupTokensByMints: calls.jup }));
vi.mock("@/lib/market/cache", () => ({ cached: (_k: string, _ttl: number, fn: () => unknown) => fn() }));
vi.mock("@/lib/env", () => ({ serverEnv: () => ({ heliusApiKey: undefined }) }));

const { classifyTx, scanWalletHoldings, scanWalletTransactions, walletFirstActivity } = await import("@/lib/solana/scan-wallet");

const SYSTEM = "11111111111111111111111111111111";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const JUP = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const SOL_MINT = "So11111111111111111111111111111111111111112";
const k = () => Keypair.generate().publicKey.toBase58();

type Bal = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { uiAmount: number | null } };
function tx(o: { keys: string[]; programs: string[]; pre: number[]; post: number[]; fee?: number; err?: unknown; preTok?: Bal[]; postTok?: Bal[]; meta?: null; blockTime?: number }) {
  return {
    blockTime: o.blockTime ?? 1_700_000_000,
    meta: o.meta === null ? null : { err: o.err ?? null, fee: o.fee ?? 5000, preBalances: o.pre, postBalances: o.post, preTokenBalances: o.preTok ?? [], postTokenBalances: o.postTok ?? [] },
    transaction: { message: { accountKeys: o.keys.map((pubkey, i) => ({ pubkey, signer: i === 0 })), instructions: o.programs.map((programId) => ({ programId })) } },
  };
}

describe("classifyTx", () => {
  const me = k(), other = k(), mint = k();

  it("a SOL payment to the wallet (paid by someone else) is received, with the full amount", () => {
    const r = classifyTx("s1", tx({ keys: [other, me], programs: [SYSTEM], pre: [5e9, 1e9], post: [4e9 - 5000, 2e9] }), me);
    expect(r).toMatchObject({ kind: "transfer_in", solChange: 1e9, success: true, feeLamports: 5000 });
    expect(r.programs).toEqual([{ id: SYSTEM, name: expect.any(String) }]);
  });

  it("a payment sent by the wallet is sent, and the network fee is not counted as part of it", () => {
    const r = classifyTx("s2", tx({ keys: [me, other], programs: [SYSTEM], pre: [10e9, 0], post: [9e9 - 5000, 1e9] }), me);
    expect(r).toMatchObject({ kind: "transfer_out", solChange: -1e9 });
  });

  it("SOL out and a token in through Jupiter is a swap; other owners' token balances are ignored", () => {
    const r = classifyTx("s3", tx({
      keys: [me, other], programs: [JUP], pre: [3e9, 0], post: [2e9 - 5000, 0],
      preTok: [{ accountIndex: 1, mint, owner: other, uiTokenAmount: { uiAmount: 900 } }],
      postTok: [{ accountIndex: 1, mint, owner: other, uiTokenAmount: { uiAmount: 400 } }, { accountIndex: 2, mint, owner: me, uiTokenAmount: { uiAmount: 500 } }],
    }), me);
    expect(r.kind).toBe("swap");
    expect(r.solChange).toBe(-1e9);
    expect(r.tokenChanges).toEqual([{ mint, change: 500 }]);
    expect(r.programs[0].name).toMatch(/Jupiter/);
  });

  it("a token-only transfer in (new token account) is received", () => {
    const r = classifyTx("s4", tx({ keys: [other, me], programs: [TOKEN], pre: [1e9, 0], post: [1e9 - 5000, 0], postTok: [{ accountIndex: 2, mint, owner: me, uiTokenAmount: { uiAmount: 42 } }] }), me);
    expect(r).toMatchObject({ kind: "transfer_in", tokenChanges: [{ mint, change: 42 }] });
  });

  it("a call to another program with no balance change is a program interaction; dust under 5000 lamports is not a transfer", () => {
    const r = classifyTx("s5", tx({ keys: [me], programs: [k()], pre: [1e9], post: [1e9 - 5000 + 2000] }), me);
    expect(r.kind).toBe("program");
    expect(r.solChange).toBe(2000);
  });

  it("a failed transaction is marked failed", () => {
    const r = classifyTx("s6", tx({ keys: [me, other], programs: [SYSTEM], pre: [1e9, 0], post: [1e9 - 5000, 0], err: { InstructionError: [0, "Custom"] } }), me);
    expect(r.success).toBe(false);
    expect(r.solChange).toBe(0);
  });

  it("missing metadata or a wallet not in the transaction gives no invented amounts", () => {
    expect(classifyTx("s7", tx({ keys: [other], programs: [], pre: [], post: [], meta: null }), me)).toMatchObject({ kind: "unknown", solChange: 0, feeLamports: 0, tokenChanges: [] });
    expect(classifyTx("s8", tx({ keys: [other, k()], programs: [SYSTEM], pre: [2e9, 0], post: [1e9, 1e9] }), me)).toMatchObject({ solChange: 0, tokenChanges: [] });
  });
});

describe("scanWalletHoldings", () => {
  const owner = k();
  const tokenA = k(), tokenB = k(), nft = k(), empty = k(), t22 = k();
  const acct = (mint: string, amount: string, decimals: number) => ({ pubkey: k(), account: { data: { parsed: { info: { mint, tokenAmount: { amount, decimals, uiAmount: Number(amount) / 10 ** decimals } } } } } });
  beforeEach(() => {
    calls.rpc.mockReset(); calls.prices.mockReset(); calls.jup.mockReset();
    calls.rpc.mockImplementation(async (_net: string, method: string, params: unknown[]) => {
      if (method === "getBalance") return { value: 2_500_000_000 };
      if (method === "getTokenAccountsByOwner") {
        const programId = (params[1] as { programId: string }).programId;
        return { value: programId === TOKEN ? [acct(tokenA, "5000000", 6), acct(tokenB, "300000000", 6), acct(nft, "1", 0), acct(empty, "0", 6)] : programId === TOKEN22 ? [acct(t22, "1000", 2)] : [] };
      }
      throw new Error(`unexpected ${method}`);
    });
  });

  it("Devnet: balances only, never priced, zero balances dropped, NFTs counted apart", async () => {
    const r = await scanWalletHoldings(owner, "devnet");
    expect(calls.prices).not.toHaveBeenCalled();
    expect(r).toMatchObject({ sol: 2.5, lamports: 2_500_000_000, pricing: "devnet", totalValueUsd: null, solValueUsd: null, nftCount: 1, nftProvider: null });
    expect(r.holdings.map((h) => h.mint)).not.toContain(empty);
    expect(r.holdings).toHaveLength(4);
    expect(r.holdings.find((h) => h.mint === nft)!.likelyNft).toBe(true);
    expect(r.holdings.find((h) => h.mint === t22)!.program).toBe("TOKEN_2022");
    expect(r.holdings.every((h) => h.priceUsd === null && h.valueUsd === null)).toBe(true);
    // Without prices, larger balances come first.
    expect(r.holdings[0].mint).toBe(tokenB);
    expect(r.unpricedCount).toBe(3);
  });

  it("Mainnet: real prices give values and a total; tokens without a price are counted, not guessed", async () => {
    calls.prices.mockResolvedValue({ [SOL_MINT]: { usdPrice: 100 }, [tokenA]: { usdPrice: 2 } });
    calls.jup.mockResolvedValue([{ id: tokenA, symbol: "AAA", name: "Token A", icon: null }]);
    const r = await scanWalletHoldings(owner, "mainnet");
    expect(r.pricing).toBe("ok");
    expect(r.solValueUsd).toBe(250);
    const a = r.holdings.find((h) => h.mint === tokenA)!;
    expect(a).toMatchObject({ symbol: "AAA", name: "Token A", priceUsd: 2, valueUsd: 10, uiAmount: 5 });
    expect(r.holdings[0].mint).toBe(tokenA);
    expect(r.totalValueUsd).toBe(260);
    expect(r.unpricedCount).toBe(2);
  });

  it("Mainnet with only the names missing: the prices and the total stay (BUG-123)", async () => {
    calls.prices.mockResolvedValue({ [SOL_MINT]: { usdPrice: 100 }, [tokenA]: { usdPrice: 2 } });
    calls.jup.mockRejectedValue(new Error("upstream 429"));
    const r = await scanWalletHoldings(owner, "mainnet");
    expect(r).toMatchObject({ pricing: "ok", solValueUsd: 250, totalValueUsd: 260 });
    expect(r.holdings[0]).toMatchObject({ mint: tokenA, symbol: null, valueUsd: 10 });
  });

  it("Mainnet with the price provider down: says unavailable and shows no total", async () => {
    calls.prices.mockRejectedValue(new Error("upstream 503"));
    const r = await scanWalletHoldings(owner, "mainnet");
    expect(r).toMatchObject({ pricing: "unavailable", totalValueUsd: null, solPriceUsd: null });
    expect(r.holdings.every((h) => h.valueUsd === null)).toBe(true);
  });
});

describe("scanWalletTransactions and first activity", () => {
  const owner = k();
  const sig = (n: number) => `${"1".repeat(80)}${String(n).padStart(8, "A")}`;
  beforeEach(() => { calls.rpc.mockReset(); });

  it("classifies each signature, keeps failed lookups as unknown with the listed status, newest first", async () => {
    calls.rpc.mockImplementation(async (_n: string, method: string, params: unknown[]) => {
      if (method === "getSignaturesForAddress") return [{ signature: sig(1), blockTime: 300, err: null }, { signature: sig(2), blockTime: 200, err: { x: 1 } }, { signature: sig(3), blockTime: 100, err: null }];
      if (method === "getTransaction") {
        if (params[0] === sig(2)) throw new Error("timeout");
        return tx({ keys: [k(), owner], programs: [SYSTEM], pre: [2e9, 0], post: [1e9, 1e9], blockTime: params[0] === sig(1) ? 300 : 100 });
      }
      throw new Error(method);
    });
    const r = await scanWalletTransactions(owner, "devnet", { limit: 20 });
    expect(r.items.map((i) => i.signature)).toEqual([sig(1), sig(2), sig(3)]);
    expect(r.items[1]).toMatchObject({ kind: "unknown", success: false, solChange: 0 });
    expect(r.items[0]).toMatchObject({ kind: "transfer_in", solChange: 1e9 });
    expect(r.nextBefore).toBeNull();
  });

  it("asks for at most 40, and gives a cursor only when the page is full", async () => {
    calls.rpc.mockImplementation(async (_n: string, method: string, params: unknown[]) => {
      if (method === "getSignaturesForAddress") {
        const { limit } = params[1] as { limit: number };
        return Array.from({ length: limit }, (_, i) => ({ signature: sig(i), blockTime: 1000 - i, err: null }));
      }
      return null;
    });
    const r = await scanWalletTransactions(owner, "mainnet", { limit: 500, before: sig(99) });
    const listCall = calls.rpc.mock.calls.find((c) => c[1] === "getSignaturesForAddress")!;
    expect(listCall[2][1]).toEqual({ limit: 40, before: sig(99) });
    expect(r.items).toHaveLength(40);
    expect(r.nextBefore).toBe(sig(39));
  });

  it("first activity is exact only when the whole history fits in one page", async () => {
    calls.rpc.mockResolvedValueOnce([{ signature: sig(1), blockTime: 50 }, { signature: sig(2), blockTime: 10 }]);
    expect(await walletFirstActivity(owner, "devnet")).toMatchObject({ blockTime: 10, exact: true, recentCount: 2 });
    calls.rpc.mockResolvedValueOnce(Array.from({ length: 1000 }, (_, i) => ({ signature: sig(i), blockTime: 5000 - i })));
    expect(await walletFirstActivity(owner, "devnet")).toMatchObject({ blockTime: 4001, exact: false });
    calls.rpc.mockResolvedValueOnce([]);
    expect(await walletFirstActivity(owner, "devnet")).toBeNull();
  });
});
