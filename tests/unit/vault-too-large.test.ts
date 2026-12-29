/** A vault transaction that does not fit in one Solana packet is a clear answer, not a server error (BUG-128). */
import { expect, it, vi } from "vitest";
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/db", () => ({ db: {} }));
vi.mock("@/lib/server/rpc", () => ({ rpc: async () => ({ value: { blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 5 } }) }));
const { unsignedTx } = await import("@/lib/server/vaults");

const ix = (keys: number) => new TransactionInstruction({ programId: Keypair.generate().publicKey, keys: Array.from({ length: keys }, () => ({ pubkey: Keypair.generate().publicKey, isSigner: false, isWritable: true })), data: Buffer.alloc(8) });

it("says so when the transaction is too large, and builds one that fits", async () => {
  const payer = Keypair.generate().publicKey;
  await expect(unsignedTx("mainnet", payer, [ix(40)])).rejects.toMatchObject({ status: 400, message: expect.stringContaining("Squads") });
  expect((await unsignedTx("mainnet", payer, [ix(5)])).transaction.length).toBeGreaterThan(100);
});
