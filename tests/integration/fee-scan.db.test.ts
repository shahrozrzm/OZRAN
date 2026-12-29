/**
 * No fee without a receipt (CR-07): the scan of the fee wallets, against the real Postgres schema. The chain is a list of
 * transactions per wallet, answered the way an RPC node answers (newest first, `until`, `before`, `limit`).
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

type Entry = { signature: string; blockTime: number; err: unknown; tx: unknown };
const chain = vi.hoisted(() => ({ down: false, calls: [] as string[], history: { devnet: [] as unknown[], mainnet: [] as unknown[] } }));
const treasury = vi.hoisted(() => ({ address: "" }));
const flags = vi.hoisted(() => ({ mainnetEnabled: false }));
const alerts = vi.hoisted(() => ({ open: new Map<string, { severity: string; title: string }>() }));

vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (network: "devnet" | "mainnet", method: string, params: unknown[]) => {
    chain.calls.push(`${network}:${method}`);
    if (chain.down) throw new Error("no answer");
    const all = chain.history[network] as Entry[]; // oldest first
    if (method === "getSignaturesForAddress") {
      const o = params[1] as { limit: number; until?: string; before?: string };
      let list = [...all].reverse();
      if (o.before) list = list.slice(list.findIndex((e) => e.signature === o.before) + 1);
      const end = o.until ? list.findIndex((e) => e.signature === o.until) : -1;
      return (end >= 0 ? list.slice(0, end) : list).slice(0, o.limit).map(({ signature, blockTime, err }) => ({ signature, blockTime, err }));
    }
    if (method === "getTransaction") return all.find((e) => e.signature === params[0])?.tx ?? null;
    throw new Error(`unexpected RPC call: ${method}`);
  }),
}));
vi.mock("@/lib/server/fees", () => ({ feeTreasuries: vi.fn(async () => [treasury.address]) }));
vi.mock("@/lib/env", async (original) => { const m = await original<typeof import("@/lib/env")>(); return { ...m, publicEnv: new Proxy(m.publicEnv, { get: (t, p) => (p === "mainnetEnabled" ? flags.mainnetEnabled : Reflect.get(t, p)) }) }; });
vi.mock("@/lib/market", () => ({ getPrices: vi.fn(async () => ({})) }));
vi.mock("@/lib/ops/alerts", () => ({
  raiseAlert: vi.fn(async (a: { fingerprint: string; severity: string; title: string }) => { alerts.open.set(a.fingerprint, a); return { id: "x", notified: false }; }),
  clearAlert: vi.fn(async (f: string) => { alerts.open.delete(f); }),
}));

const SYSTEM = "11111111111111111111111111111111";
const POOL = "DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb";
const HOUR = 3_600_000;
const k = () => Keypair.generate().publicKey.toBase58();

describe.skipIf(!url)("the scan of the fee wallets", async () => {
  const { db } = await import("@/lib/server/db");
  const { scanFeeWallets, FEE_SCAN } = await import("@/lib/server/fee-scan");
  const { LAUNCHPAD_PROGRAM_ID } = await import("@/lib/launchpad/program");
  const KEY = "fees.scan";
  const kept = await db.systemSetting.findUnique({ where: { key: KEY } });
  const user = await db.user.create({ data: {} });
  const linked = k();
  await db.wallet.create({ data: { userId: user.id, address: linked, verifiedAt: new Date() } });
  const T0 = Date.parse("2026-12-25T00:00:00Z");
  let n = 0;
  const made: string[] = [];

  /** A transaction of `payer` that sends `fee` lamports to the fee wallet, next to an instruction of `program`. */
  const add = (at: number, o: { payer?: string; program?: string; type?: string; fee?: number; err?: unknown; network?: "devnet" | "mainnet"; unreadable?: boolean } = {}) => {
    const payer = o.payer ?? k(), fee = o.fee ?? 6_000, signature = `scan-${process.pid}-${T0}-${n++}`, mint = k();
    made.push(signature);
    (chain.history[o.network ?? "devnet"] as Entry[]).push({
      signature, blockTime: at / 1000, err: o.err ?? null,
      tx: o.unreadable ? null : {
        blockTime: at / 1000,
        meta: {
          err: o.err ?? null, fee: 5_000, preBalances: [5_000_000_000, 0], postBalances: [5_000_000_000 + 2_000_000 - fee - 5_000, fee],
          preTokenBalances: [{ accountIndex: 2, mint, owner: payer, uiTokenAmount: { amount: "2000", decimals: 6 } }],
          postTokenBalances: [{ accountIndex: 2, mint, owner: payer, uiTokenAmount: { amount: "1000", decimals: 6 } }],
        },
        transaction: { message: {
          accountKeys: [{ pubkey: payer, signer: true }, { pubkey: treasury.address, signer: false }],
          instructions: [{ programId: o.program ?? POOL, ...(o.type && { parsed: { type: o.type } }) }, { programId: SYSTEM, parsed: { type: "transfer", info: { source: payer, destination: treasury.address, lamports: fee } } }],
        } },
      },
    });
    return signature;
  };
  const receipts = async (...signatures: string[]) => (await db.feeReceipt.findMany({ where: { signature: { in: signatures } }, select: { signature: true } })).map((r) => r.signature).sort();
  const place = async () => ((await db.systemSetting.findUnique({ where: { key: KEY } }))?.value ?? {}) as Record<string, { until?: string; failingSince?: number }>;

  beforeEach(async () => {
    treasury.address = k(); flags.mainnetEnabled = false; chain.down = false; chain.calls = []; chain.history = { devnet: [], mainnet: [] }; alerts.open.clear();
    await db.systemSetting.deleteMany({ where: { key: KEY } });
  });
  afterAll(async () => {
    await db.systemSetting.deleteMany({ where: { key: KEY } });
    if (kept) await db.systemSetting.create({ data: { key: KEY, value: kept.value as object } });
    await db.feeReceipt.deleteMany({ where: { signature: { in: made } } });
    await db.tradingHistory.deleteMany({ where: { userId: user.id } });
    await db.transaction.deleteMany({ where: { userId: user.id } });
    await db.wallet.deleteMany({ where: { userId: user.id } });
    await db.user.delete({ where: { id: user.id } });
  });

  it("gives every swap fee a receipt, a linked wallet also its trade, and then costs one call per run", async () => {
    const own = add(T0 - HOUR, { payer: linked }), stranger = add(T0 - HOUR / 2);
    expect(await scanFeeWallets(T0)).toMatchObject({ wallets: 1, looked: 2, receipts: 2, errors: 0 });
    expect(await receipts(own, stranger)).toEqual([own, stranger].sort());
    expect(await db.feeReceipt.findFirst({ where: { signature: own } })).toMatchObject({ userId: user.id, payerWallet: linked, lamports: 6_000n, network: "devnet" });
    expect(await db.feeReceipt.findFirst({ where: { signature: stranger } })).toMatchObject({ userId: null });
    expect((await db.tradingHistory.findMany({ where: { signature: { in: [own, stranger] } } })).map((t) => t.signature)).toEqual([own]);
    chain.calls = [];
    expect(await scanFeeWallets(T0)).toMatchObject({ looked: 0, receipts: 0 });
    expect(chain.calls).toEqual(["devnet:getSignaturesForAddress"]);
  });

  it("starts a day back, and leaves alone what is not a fee without a receipt", async () => {
    const old = add(T0 - 25 * HOUR);
    const failed = add(T0 - 4 * HOUR, { err: { InstructionError: [0, "Custom"] } });
    const launch = add(T0 - 3 * HOUR, { program: LAUNCHPAD_PROGRAM_ID });
    const gift = add(T0 - 3 * HOUR, { program: SYSTEM, fee: 7_000_000 });
    const dust = add(T0 - 3 * HOUR, { fee: 999 });
    expect(await scanFeeWallets(T0)).toMatchObject({ looked: 3, receipts: 0, waiting: 0, alerts: 0 });
    expect(await receipts(old, failed, launch, gift, dust)).toEqual([]);
    expect(alerts.open.size).toBe(0);
    expect(Object.values(await place())).toEqual([{ until: dust }]);
  });

  it("looks at a few per run, the oldest first, and goes on where it stopped", async () => {
    const all = Array.from({ length: FEE_SCAN.perRun + 2 }, (_, i) => add(T0 - HOUR + i * 1_000));
    expect(await scanFeeWallets(T0)).toMatchObject({ looked: FEE_SCAN.perRun, receipts: FEE_SCAN.perRun });
    expect(await receipts(...all)).toEqual(all.slice(0, FEE_SCAN.perRun).sort());
    expect(await scanFeeWallets(T0)).toMatchObject({ looked: 2, receipts: 2 });
    expect(await receipts(...all)).toEqual([...all].sort());
  });

  it("waits for a token creation to be recorded, serves later swaps meanwhile, and tells staff when it never is", async () => {
    const creation = add(T0 - HOUR, { program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", type: "initializeMint2", fee: 50_000_000, network: "mainnet" });
    const swap = add(T0 - HOUR / 2, { program: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C", network: "mainnet" });
    flags.mainnetEnabled = true;
    expect(await scanFeeWallets(T0)).toMatchObject({ waiting: 1, receipts: 1, alerts: 0 });
    expect(await receipts(creation, swap)).toEqual([swap]);
    expect(await scanFeeWallets(T0 + HOUR / 2)).toMatchObject({ looked: 1, waiting: 1 });
    expect(await scanFeeWallets(T0 + 2 * HOUR)).toMatchObject({ looked: 1, waiting: 0, alerts: 1 });
    expect([...alerts.open.entries()]).toMatchObject([[`fee-unrecorded:${creation}`, { severity: "warning", title: "Fee arrived without a record (mainnet)" }]]);
    expect(await scanFeeWallets(T0 + 3 * HOUR)).toMatchObject({ looked: 0 });
  });

  it("a recorded creation needs nothing more", async () => {
    const creation = add(T0 - 3 * HOUR, { program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", type: "initializeMint2" });
    await db.feeReceipt.create({ data: { feeKey: "token_creation", network: "devnet", payerWallet: k(), treasury: treasury.address, lamports: 6_000n, signature: creation, paidAt: new Date(T0), description: "x" } });
    expect(await scanFeeWallets(T0)).toMatchObject({ looked: 0, alerts: 0 });
  });

  it("a transaction the network does not return yet is tried again", async () => {
    const s = add(T0 - HOUR, { unreadable: true });
    expect(await scanFeeWallets(T0)).toMatchObject({ waiting: 1, receipts: 0 });
    const e = chain.history.devnet.pop() as Entry; chain.history.devnet = [];
    const again = add(T0 - HOUR); // the same payment, readable now
    (chain.history.devnet[0] as Entry).signature = e.signature;
    expect(await scanFeeWallets(T0)).toMatchObject({ waiting: 0, receipts: 1 });
    expect(await receipts(s, again)).toEqual([s]);
  });

  it("reads Mainnet only when it is enabled", async () => {
    add(T0 - HOUR, { program: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C", network: "mainnet" });
    expect(await scanFeeWallets(T0)).toMatchObject({ wallets: 1, receipts: 0 });
    expect(chain.calls.some((c) => c.startsWith("mainnet"))).toBe(false);
  });

  it("an RPC failure loses nothing; after a day staff are told, until it works again", async () => {
    add(T0 - HOUR);
    await scanFeeWallets(T0);
    const late = add(T0 + HOUR);
    chain.down = true;
    expect(await scanFeeWallets(T0 + 2 * HOUR)).toMatchObject({ errors: 1, receipts: 0 });
    expect(alerts.open.size).toBe(0);
    await scanFeeWallets(T0 + 27 * HOUR);
    expect([...alerts.open.keys()]).toEqual([`fee-scan:devnet:${treasury.address}`]);
    chain.down = false;
    expect(await scanFeeWallets(T0 + 28 * HOUR)).toMatchObject({ errors: 0, receipts: 1 });
    expect(alerts.open.size).toBe(0);
    expect(await receipts(late)).toEqual([late]);
    expect(Object.values(await place())).toEqual([{ until: late }]);
  });
});
