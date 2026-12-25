import { beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import { metadataPda } from "@/lib/solana/metaplex";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@/lib/solana/constants";

const responses = new Map<string, unknown>();
vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_n: string, method: string, params: unknown[]) => responses.get(`${method}:${String(params[0])}`) ?? null),
}));
const { verifyTokenCreation } = await import("@/lib/solana/verify-token");

const wallet = Keypair.generate().publicKey.toBase58();
const mint = Keypair.generate().publicKey.toBase58();
const treasury = Keypair.generate().publicKey.toBase58();
const SIG = "5".repeat(88);
const URI = "https://ozran.app/api/tokens/metadata/abc";
const FORMER_URI = "https://former.example/api/tokens/metadata/abc";

function metaplexAccount(uri: string, isMutable: boolean) {
  const s = (v: string) => { const b = Buffer.from(v); const l = Buffer.alloc(4); l.writeUInt32LE(b.length); return Buffer.concat([l, b]); };
  const buf = Buffer.concat([Buffer.from([4]), new PublicKey(wallet).toBuffer(), new PublicKey(mint).toBuffer(), s("Test"), s("TST"), s(uri), Buffer.from([0, 0]), Buffer.from([0]), Buffer.from([1]), Buffer.from([isMutable ? 1 : 0])]);
  return { value: { data: [buf.toString("base64"), "base64"] } };
}

const expected = { network: "devnet" as const, wallet, mint, program: "SPL_TOKEN" as const, decimals: 6, supply: 1_000_000n, uris: [URI, FORMER_URI], revokeMint: true, revokeFreeze: false, immutableMeta: false, fee: null };

function setChain(o: { err?: unknown; mintAuthority?: string | null; freezeAuthority?: string | null; supply?: string; feePaid?: number; uri?: string; owner?: string; t22?: { updateAuthority: string | null; pointer?: { authority: string | null; metadataAddress: string | null } | null } } = {}) {
  responses.clear();
  const keys = [{ pubkey: wallet, signer: true }, { pubkey: mint, signer: true }, { pubkey: treasury, signer: false }];
  responses.set(`getTransaction:${SIG}`, { meta: { err: o.err ?? null, fee: 5000, preBalances: [10, 0, 100], postBalances: [5, 0, 100 + (o.feePaid ?? 0)] }, transaction: { message: { accountKeys: keys } } });
  responses.set(`getAccountInfo:${mint}`, { value: { owner: o.owner ?? (o.t22 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID), data: { parsed: { type: "mint", info: {
    mintAuthority: o.mintAuthority === undefined ? null : o.mintAuthority, freezeAuthority: o.freezeAuthority === undefined ? wallet : o.freezeAuthority, decimals: 6, supply: o.supply ?? "1000000",
    extensions: o.t22 ? [
      ...(o.t22.pointer === null ? [] : [{ extension: "metadataPointer", state: o.t22.pointer ?? { authority: o.t22.updateAuthority, metadataAddress: mint } }]),
      { extension: "tokenMetadata", state: { name: "Test", symbol: "TST", uri: o.uri ?? URI, updateAuthority: o.t22.updateAuthority } },
    ] : undefined,
  } } } } });
  responses.set(`getAccountInfo:${metadataPda(new PublicKey(mint)).toBase58()}`, metaplexAccount(o.uri ?? URI, true));
}

describe("verifyTokenCreation", () => {
  beforeEach(() => setChain());

  it("confirms a transaction whose on-chain state matches the request", async () => {
    await expect(verifyTokenCreation(SIG, expected)).resolves.toMatchObject({ status: "confirmed", name: "Test", symbol: "TST" });
  });
  it("reports pending when the transaction is not visible yet", async () => {
    responses.delete(`getTransaction:${SIG}`);
    await expect(verifyTokenCreation(SIG, expected)).resolves.toEqual({ status: "pending" });
  });
  it("rejects a failed transaction", async () => {
    setChain({ err: { InstructionError: [0, "Custom"] } });
    await expect(verifyTokenCreation(SIG, expected)).resolves.toMatchObject({ status: "failed" });
  });
  it("rejects when a requested revocation did not happen", async () => {
    setChain({ mintAuthority: wallet });
    await expect(verifyTokenCreation(SIG, expected)).resolves.toMatchObject({ status: "failed", reason: expect.stringMatching(/Mint authority/) });
  });
  it("rejects when the freeze authority was revoked although the user kept it", async () => {
    setChain({ freezeAuthority: Keypair.generate().publicKey.toBase58() });
    await expect(verifyTokenCreation(SIG, expected)).resolves.toMatchObject({ status: "failed", reason: expect.stringMatching(/Freeze/) });
  });
  it("rejects a supply mismatch", async () => {
    setChain({ supply: "999" });
    await expect(verifyTokenCreation(SIG, expected)).resolves.toMatchObject({ status: "failed", reason: expect.stringMatching(/Supply/) });
  });
  it("accepts the site's former address of the same file, for both token programs", async () => {
    setChain({ uri: FORMER_URI });
    await expect(verifyTokenCreation(SIG, expected)).resolves.toMatchObject({ status: "confirmed" });
    setChain({ uri: FORMER_URI, t22: { updateAuthority: wallet } });
    await expect(verifyTokenCreation(SIG, { ...expected, program: "TOKEN_2022" })).resolves.toMatchObject({ status: "confirmed" });
    setChain({ uri: FORMER_URI.replace("abc", "abd"), t22: { updateAuthority: wallet } });
    await expect(verifyTokenCreation(SIG, { ...expected, program: "TOKEN_2022" })).resolves.toMatchObject({ status: "failed", reason: expect.stringMatching(/metadata/i) });
  });
  it("rejects metadata pointing to another URI", async () => {
    setChain({ uri: "https://evil.example/x.json" });
    await expect(verifyTokenCreation(SIG, expected)).resolves.toMatchObject({ status: "failed", reason: expect.stringMatching(/metadata/i) });
  });
  it("rejects a transaction signed by another wallet", async () => {
    await expect(verifyTokenCreation(SIG, { ...expected, wallet: Keypair.generate().publicKey.toBase58() })).resolves.toMatchObject({ status: "failed" });
  });
  it("flags another wallet's transaction as foreign, also when it failed on-chain (BUG-017)", async () => {
    const other = { ...expected, wallet: Keypair.generate().publicKey.toBase58() };
    await expect(verifyTokenCreation(SIG, other)).resolves.toMatchObject({ status: "failed", foreign: true });
    setChain({ err: { InstructionError: [0, "Custom"] } });
    await expect(verifyTokenCreation(SIG, other)).resolves.toMatchObject({ status: "failed", foreign: true });
    // The creator's own failed transaction is not foreign.
    await expect(verifyTokenCreation(SIG, expected)).resolves.toEqual({ status: "failed", reason: "Transaction failed on-chain" });
  });
  it("requires the platform fee to reach the treasury", async () => {
    const fee = { lamports: 50n, treasury };
    setChain({ feePaid: 10 });
    await expect(verifyTokenCreation(SIG, { ...expected, fee })).resolves.toMatchObject({ status: "failed", reason: expect.stringMatching(/fee/) });
    setChain({ feePaid: 50 });
    await expect(verifyTokenCreation(SIG, { ...expected, fee })).resolves.toMatchObject({ status: "confirmed" });
  });
  it("checks Token-2022 embedded metadata and immutability", async () => {
    setChain({ t22: { updateAuthority: wallet } });
    const e = { ...expected, program: "TOKEN_2022" as const };
    await expect(verifyTokenCreation(SIG, e)).resolves.toMatchObject({ status: "confirmed" });
    await expect(verifyTokenCreation(SIG, { ...e, immutableMeta: true })).resolves.toMatchObject({ status: "failed" });
    setChain({ t22: { updateAuthority: null } });
    await expect(verifyTokenCreation(SIG, { ...e, immutableMeta: true })).resolves.toMatchObject({ status: "confirmed" });
  });
  it("rejects Token-2022 metadata pointing elsewhere, missing, or still re-pointable when immutable", async () => {
    const e = { ...expected, program: "TOKEN_2022" as const };
    setChain({ t22: { updateAuthority: wallet, pointer: { authority: wallet, metadataAddress: treasury } } });
    await expect(verifyTokenCreation(SIG, e)).resolves.toMatchObject({ status: "failed", reason: expect.stringMatching(/pointer/) });
    setChain({ t22: { updateAuthority: wallet, pointer: null } });
    await expect(verifyTokenCreation(SIG, e)).resolves.toMatchObject({ status: "failed", reason: expect.stringMatching(/pointer/) });
    setChain({ t22: { updateAuthority: null, pointer: { authority: wallet, metadataAddress: mint } } });
    await expect(verifyTokenCreation(SIG, { ...e, immutableMeta: true })).resolves.toMatchObject({ status: "failed", reason: expect.stringMatching(/pointer/) });
  });
  it("rejects an account owned by the wrong program", async () => {
    setChain({ owner: TOKEN_2022_PROGRAM_ID });
    await expect(verifyTokenCreation(SIG, expected)).resolves.toMatchObject({ status: "failed" });
  });
});
