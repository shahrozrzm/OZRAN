/** What stands between "Create" and the wallet window on Mainnet (BUG-144, BUG-145, BUG-146). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComputeBudgetProgram, Keypair, PublicKey, VersionedTransaction, type Connection } from "@solana/web3.js";
import { sendSerializedWithWallet, sendWithWallet } from "@/lib/client/send-tx";
import { estimateCost } from "@/lib/launchpad/launch-cost";
import { forwardRpc } from "@/lib/server/rpc-proxy";
import { withPriority } from "@/lib/solana/simulate";
import { buildCreateTokenInstructions, buildMintMoreInstructions, buildRevokeAuthorityInstruction } from "@/lib/solana/token-builder";
import { poolNetworkCost } from "@/lib/solana/cpmm";

const owner = Keypair.generate().publicKey;
const mint = Keypair.generate();
const HASH = "11111111111111111111111111111111";

/** A node that is behind: it knows no blockhash another node gave out, and only runs a trial with one of its own. */
const behind = () => {
  const simulateTransaction = vi.fn(async (tx: unknown, config?: { replaceRecentBlockhash?: boolean; sigVerify?: boolean }) =>
    ({ value: { err: tx instanceof VersionedTransaction && config?.replaceRecentBlockhash && config.sigVerify === false ? null : "BlockhashNotFound", logs: [], accounts: [{ lamports: 5 }] } }));
  return { getLatestBlockhash: async () => ({ blockhash: HASH, lastValidBlockHeight: 10 }), getMultipleAccountsInfo: async () => [null], getFeeForMessage: async () => ({ value: 5_000 }), simulateTransaction } as unknown as Connection;
};
const create = () => buildCreateTokenInstructions({ program: "SPL_TOKEN", name: "A", symbol: "A", uri: "https://ozran.ir/a", decimals: 6, supplyBaseUnits: 1n, revokeMint: true, revokeFreeze: true, immutableMetadata: false }, { wallet: owner, mint: mint.publicKey }, 1, "mainnet");

describe("the trial run before the wallet opens", () => {
  it("reaches the wallet although the node does not know the blockhash", async () => {
    const sendTransaction = vi.fn(async (tx: unknown, connection: unknown, options: unknown) => { void [tx, connection, options]; return "sig"; });
    await expect(sendWithWallet(behind(), { publicKey: owner, sendTransaction }, create(), [mint])).resolves.toEqual({ signature: "sig", lastValidBlockHeight: 10 });
    const tx = sendTransaction.mock.calls[0][0] as import("@solana/web3.js").Transaction;
    expect(tx.recentBlockhash).toBe(HASH); // what the wallet signs keeps its own blockhash and the mint's signature
    expect(tx.signatures.find((s) => s.publicKey.equals(mint.publicKey))?.signature).toBeTruthy();
    const b64 = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
    await expect(sendSerializedWithWallet(behind(), { publicKey: owner, sendTransaction }, b64)).resolves.toBe("sig");
  });
  it("still stops a transaction that would fail", async () => {
    const c = { ...behind(), simulateTransaction: async () => ({ value: { err: { InstructionError: [1, "InvalidAccountData"] }, logs: [] } }) } as unknown as Connection;
    const sendTransaction = vi.fn();
    await expect(sendWithWallet(c, { publicKey: owner, sendTransaction }, create(), [mint])).rejects.toThrow("SIMULATION_FAILED");
    expect(sendTransaction).not.toHaveBeenCalled();
  });
  it("prices a launch on such a node too", async () => {
    expect(await estimateCost(behind(), owner, create(), [mint.publicKey])).toMatchObject({ ok: true, rentLamports: 5 });
  });
});

describe("priority on Mainnet", () => {
  const kinds = (ixs: { programId: PublicKey; data: Uint8Array }[]) => ixs.filter((i) => i.programId.equals(ComputeBudgetProgram.programId)).map((i) => i.data[0]);
  const revoke = [buildRevokeAuthorityInstruction("SPL_TOKEN", mint.publicKey, owner, "mint")];
  it("prices changes to a token, and leaves Devnet as it was", () => {
    expect(kinds(withPriority(revoke, "mainnet"))).toEqual([2, 3]);
    expect(kinds(withPriority(buildMintMoreInstructions("TOKEN_2022", mint.publicKey, owner, 1n, 6, 1n), "mainnet"))).toEqual([2, 3]);
    expect(withPriority(revoke, "devnet")).toBe(revoke);
  });
  it("keeps a limit or price that is there: a second one would be refused by the network", () => {
    expect(kinds(withPriority([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ...revoke], "mainnet")).sort()).toEqual([2, 3]);
    expect(kinds(withPriority(create(), "mainnet"))).toEqual([2, 3]);
  });
});

it("a pool costs what Mainnet charged in the trial of 2026-12-28, plus the priority fee", () => {
  expect(poolNetworkCost("mainnet")).toBe(15_596_775n + 5_000n + 40_000n);
  expect(poolNetworkCost("devnet")).toBe(15_596_775n + 5_000n);
});

describe("passing on a signed transaction", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  const late = { jsonrpc: "2.0", id: 1, error: { code: -32002, message: "Transaction simulation failed: Blockhash not found", data: { err: "BlockhashNotFound" } } };
  const send = async (answers: unknown[]) => {
    vi.useFakeTimers();
    const bodies: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: { body: string }) => { bodies.push(init.body); return Response.json(answers[Math.min(bodies.length, answers.length) - 1]); }));
    const p = forwardRpc("mainnet", "signed-bytes", ["sendTransaction"]).then((r) => r.text());
    await vi.runAllTimersAsync();
    return { text: await p, bodies };
  };
  it("asks again with the same bytes only when the node did not know the blockhash", async () => {
    const r = await send([late, { result: "sig" }]);
    expect(r.text).toContain("sig");
    expect(r.bodies).toEqual(["signed-bytes", "signed-bytes"]);
  });
  it("gives up after three, and never repeats any other answer", async () => {
    expect((await send([late])).bodies).toHaveLength(3);
    expect((await send([{ error: { code: -32002, message: "insufficient funds" } }])).bodies).toHaveLength(1);
    expect((await send([{ result: "sig" }])).bodies).toHaveLength(1);
  });
});
