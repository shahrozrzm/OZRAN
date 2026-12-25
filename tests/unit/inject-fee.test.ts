import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddressLookupTableAccount, ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";

const accounts = new Map<string, unknown>();
let balance = 0;
let minimum: number | null = 329_600;
vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_n: string, method: string, params: unknown[]) => {
    if (method === "getBalance") return { value: balance };
    if (method === "getMinimumBalanceForRentExemption") { if (minimum == null) throw new Error("no answer"); return minimum; }
    return accounts.get(String(params[0])) ?? { value: null };
  }),
}));
vi.mock("@/lib/market/cache", () => ({ cached: (_k: string, _t: number, f: () => unknown) => f() }));
const { addFeeTransfer, canReceiveLamports } = await import("@/lib/trade/inject-fee");
const { RENT_MIN_FALLBACK } = await import("@/lib/trade/swap-fee");

const payer = Keypair.generate().publicKey;
const treasury = Keypair.generate().publicKey;
const JUP = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");

/** An on-chain address lookup table account, as the RPC returns it. */
function lookupTable(addresses: PublicKey[]) {
  const head = Buffer.alloc(56);
  head.writeUInt32LE(1, 0);
  head.writeBigUInt64LE(2n ** 64n - 1n, 4);
  head[21] = 1;
  return Buffer.concat([head, ...addresses.map((a) => a.toBuffer())]);
}

function jupiterLike(opts: { routeKeys?: number; dataBytes?: number; extraIxs?: number } = {}) {
  const routeKeys = Array.from({ length: opts.routeKeys ?? 20 }, () => Keypair.generate().publicKey);
  const altKey = Keypair.generate().publicKey;
  accounts.set(altKey.toBase58(), { value: { data: [lookupTable(routeKeys).toString("base64"), "base64"] } });
  const table = new AddressLookupTableAccount({ key: altKey, state: AddressLookupTableAccount.deserialize(lookupTable(routeKeys)) });
  const route = new TransactionInstruction({ programId: JUP, keys: [{ pubkey: payer, isSigner: true, isWritable: true }, ...routeKeys.map((k) => ({ pubkey: k, isSigner: false, isWritable: true }))], data: Buffer.alloc(opts.dataBytes ?? 40, 7) });
  const extra = Array.from({ length: opts.extraIxs ?? 0 }, () => new TransactionInstruction({ programId: JUP, keys: [], data: Buffer.alloc(200, 1) }));
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi", instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 5_000 }), route, ...extra] }).compileToV0Message([table]);
  return { b64: Buffer.from(new VersionedTransaction(msg).serialize()).toString("base64"), table, route };
}

const decode = (b64: string, table: AddressLookupTableAccount) => {
  const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
  return { tx, msg: TransactionMessage.decompile(tx.message, { addressLookupTableAccounts: [table] }) };
};

beforeEach(() => { accounts.clear(); balance = 0; minimum = 329_600; });

describe("addFeeTransfer", () => {
  it("appends exactly one payer → treasury transfer and leaves the route, blockhash and lookups intact", async () => {
    const { b64, table, route } = jupiterLike();
    const out = await addFeeTransfer(b64, payer.toBase58(), treasury.toBase58(), 3_000_000n);
    expect(out).not.toBeNull();
    const before = decode(b64, table), after = decode(out!, table);
    expect(after.tx.message.recentBlockhash).toBe(before.tx.message.recentBlockhash);
    expect(after.tx.message.addressTableLookups.map((l) => l.accountKey.toBase58())).toEqual([table.key.toBase58()]);
    expect(after.msg.instructions).toHaveLength(before.msg.instructions.length + 1);
    const routeAfter = after.msg.instructions[2];
    expect(routeAfter.programId.equals(JUP)).toBe(true);
    expect(routeAfter.keys.map((k) => k.pubkey.toBase58())).toEqual(route.keys.map((k) => k.pubkey.toBase58()));
    expect(Buffer.from(routeAfter.data).equals(Buffer.from(route.data))).toBe(true);
    const fee = after.msg.instructions.at(-1)!;
    expect(fee.programId.equals(SystemProgram.programId)).toBe(true);
    expect(fee.keys[0].pubkey.equals(payer) && fee.keys[1].pubkey.equals(treasury)).toBe(true);
    expect(Buffer.from(fee.data).readBigUInt64LE(4)).toBe(3_000_000n);
  });
  it("raises the compute limit Jupiter set by 1,000 units for the transfer", async () => {
    const { b64, table } = jupiterLike();
    const { msg } = decode((await addFeeTransfer(b64, payer.toBase58(), treasury.toBase58(), 1_000n))!, table);
    expect(Buffer.from(msg.instructions[0].data).readUInt32LE(1)).toBe(201_000);
  });
  it("refuses a transaction paid by someone else", async () => {
    const { b64 } = jupiterLike();
    await expect(addFeeTransfer(b64, treasury.toBase58(), treasury.toBase58(), 1_000n)).rejects.toThrow("PAYER_MISMATCH");
  });
  it("fails closed when a lookup table cannot be read", async () => {
    const { b64, table } = jupiterLike();
    accounts.delete(table.key.toBase58());
    await expect(addFeeTransfer(b64, payer.toBase58(), treasury.toBase58(), 1_000n)).rejects.toThrow("LOOKUP_TABLE_MISSING");
  });
  it("returns null instead of an oversized transaction, so the swap can go out without the fee", async () => {
    // Close to the 1232-byte packet limit: adding a transfer (and the treasury key) pushes it over.
    let probe = jupiterLike({ extraIxs: 4, dataBytes: 40 });
    const size = (b: string) => Buffer.from(b, "base64").length;
    let data = 40;
    while (size(probe.b64) < 1232 - 30 && data < 2000) { data += 10; probe = jupiterLike({ extraIxs: 4, dataBytes: data }); }
    expect(size(probe.b64)).toBeLessThanOrEqual(1232);
    expect(await addFeeTransfer(probe.b64, payer.toBase58(), treasury.toBase58(), 1_000n)).toBeNull();
  });
});

describe("canReceiveLamports", () => {
  it("lets an empty treasury take a fee at or above the network's present minimum, but not below", async () => {
    expect(await canReceiveLamports(treasury.toBase58(), 329_600n)).toBe(true);
    expect(await canReceiveLamports(treasury.toBase58(), 329_599n)).toBe(false);
    balance = 329_000;
    expect(await canReceiveLamports(treasury.toBase58(), 1_000n)).toBe(true);
  });
  it("uses the older, higher minimum while the network does not answer", async () => {
    minimum = null;
    expect(await canReceiveLamports(treasury.toBase58(), RENT_MIN_FALLBACK)).toBe(true);
    expect(await canReceiveLamports(treasury.toBase58(), RENT_MIN_FALLBACK - 1n)).toBe(false);
  });
  it("lets a funded treasury take any fee", async () => {
    balance = 10_000_000;
    expect(await canReceiveLamports(treasury.toBase58(), 1_000n)).toBe(true);
  });
});
