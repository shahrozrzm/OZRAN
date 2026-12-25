/** The database gives real (Mainnet) receipts their own number series without gaps (CR-13). */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("the number of a real receipt", async () => {
  const { db } = await import("@/lib/server/db");
  const undo = new Error("undo");
  /** The numbers are given out under a lock that lasts as long as the transaction, so other tests cannot get in between. */
  const inTransaction = (run: (t: Parameters<Parameters<typeof db.$transaction>[0]>[0], receipt: (id: string, network?: "devnet" | "mainnet") => object) => Promise<void>) =>
    db.$transaction(async (t) => {
      const tag = `nr-${process.pid}-${Date.now()}`;
      await run(t, (id, network = "mainnet") => ({ feeKey: "trading_bps", network, payerWallet: "w", treasury: "t", lamports: 1_000n, signature: `${tag}-${id}`, paidAt: new Date(), description: "x" }));
      throw undo;
    }).catch((e) => { if (e !== undo) throw e; });

  it("counts on by one, also after a receipt that was already there, and leaves test SOL out", async () => {
    await inTransaction(async (t, receipt) => {
      const add = async (id: string, network?: "devnet") => (await t.feeReceipt.create({ data: receipt(id, network) as never })).mainnetNumber;
      const first = (await add("a"))!;
      expect(first).toBeGreaterThan(0);
      expect((await t.feeReceipt.createMany({ data: [receipt("a") as never], skipDuplicates: true })).count).toBe(0);
      expect(await add("test", "devnet")).toBeNull();
      expect(await add("b")).toBe(first + 1);
      expect(await add("c")).toBe(first + 2);
    });
  });

  it("cannot be chosen by code or changed later", async () => {
    await inTransaction(async (t, receipt) => {
      const a = await t.feeReceipt.create({ data: { ...receipt("a"), mainnetNumber: 999_999 } as never });
      expect(a.mainnetNumber).not.toBe(999_999);
      const test = await t.feeReceipt.create({ data: { ...receipt("b", "devnet"), mainnetNumber: 5 } as never });
      expect(test.mainnetNumber).toBeNull();
      await expect(t.feeReceipt.update({ where: { id: a.id }, data: { mainnetNumber: 1_000_000 } })).rejects.toThrow(/cannot be changed/);
    });
  });
});
