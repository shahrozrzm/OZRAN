/**
 * Executes the Token Creator's transactions in an in-process Solana VM (LiteSVM) with the real
 * SPL Token, Token-2022 and Metaplex Token Metadata programs, then checks the resulting accounts.
 * The Metaplex program binary is fetched once from mainnet into .cache/ (the test is skipped offline).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, beforeAll } from "vitest";
import { LiteSVM } from "litesvm";
import { address, getTransactionDecoder, lamports } from "@solana/kit";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { getMint, unpackMint, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getTokenMetadata, AccountLayout, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { unpack as unpackTokenMetadata } from "@solana/spl-token-metadata";
import { buildCreateTokenInstructions, buildRevokeAuthorityInstruction, mintAccountSize, type TokenPlan } from "@/lib/solana/token-builder";
import { decodeMetadata, metadataPda, updateMetadataV2Instruction } from "@/lib/solana/metaplex";
import { METADATA_PROGRAM_ID } from "@/lib/solana/constants";

void getMint; void getTokenMetadata;
const MPL = path.resolve(__dirname, "../../.cache/mpl_token_metadata.so");
const hasMpl = existsSync(MPL);

function setup() {
  const svm = new LiteSVM();
  if (hasMpl) svm.addProgramFromFile(address(METADATA_PROGRAM_ID), MPL);
  const wallet = Keypair.generate();
  svm.airdrop(address(wallet.publicKey.toBase58()), lamports(10_000_000_000n));
  return { svm, wallet };
}

function send(svm: LiteSVM, ixs: ReturnType<typeof buildCreateTokenInstructions>, payer: Keypair, ...signers: Keypair[]) {
  const tx = new Transaction().add(...ixs);
  tx.recentBlockhash = svm.latestBlockhash();
  tx.feePayer = payer.publicKey;
  tx.sign(payer, ...signers);
  const bytes = tx.serialize();
  expect(bytes.length).toBeLessThanOrEqual(1232);
  const res = svm.sendTransaction(getTransactionDecoder().decode(bytes));
  const err = "err" in res && typeof res.err === "function" ? res.err() : null;
  if (err !== null && err !== undefined) {
    const logs = "meta" in res && typeof res.meta === "function" ? res.meta().logs() : [];
    throw new Error(`tx failed: ${String(err)}\n${logs.join("\n")}`);
  }
  return res;
}

function account(svm: LiteSVM, key: PublicKey) {
  const a = svm.getAccount(address(key.toBase58()));
  if (!a.exists) throw new Error(`missing account ${key.toBase58()}`);
  return { data: Buffer.from(a.data), owner: new PublicKey(a.programAddress), lamports: a.lamports };
}

const basePlan = (program: TokenPlan["program"]): TokenPlan => ({
  program, name: "OZRAN Test", symbol: "OZT", uri: "https://example.com/m.json", decimals: 6,
  supplyBaseUnits: 1_000_000_000_000n, revokeMint: false, revokeFreeze: false, immutableMetadata: false,
});

function create(svm: LiteSVM, wallet: Keypair, plan: TokenPlan) {
  const mint = Keypair.generate();
  const { rentBytes } = mintAccountSize(plan, mint.publicKey, wallet.publicKey);
  const rent = Number(svm.minimumBalanceForRentExemption(BigInt(rentBytes)));
  send(svm, buildCreateTokenInstructions(plan, { wallet: wallet.publicKey, mint: mint.publicKey }, rent), wallet, mint);
  const programId = plan.program === "TOKEN_2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const acc = account(svm, mint.publicKey);
  const info = unpackMint(mint.publicKey, { data: acc.data, owner: acc.owner, lamports: Number(acc.lamports), executable: false }, programId);
  const ata = getAssociatedTokenAddressSync(mint.publicKey, wallet.publicKey, false, programId);
  const bal = AccountLayout.decode(account(svm, ata).data.subarray(0, AccountLayout.span)).amount;
  return { mint, info, acc, bal, programId };
}

describe.skipIf(!hasMpl)("Token creation in LiteSVM — SPL Token + Metaplex", () => {
  let ctx: ReturnType<typeof setup>;
  beforeAll(() => { ctx = setup(); });

  it("creates a mint, metadata and mints the full supply, keeping authorities by default", () => {
    const { mint, info, bal } = create(ctx.svm, ctx.wallet, basePlan("SPL_TOKEN"));
    expect(info.decimals).toBe(6);
    expect(info.supply).toBe(1_000_000_000_000n);
    expect(info.mintAuthority?.toBase58()).toBe(ctx.wallet.publicKey.toBase58());
    expect(info.freezeAuthority?.toBase58()).toBe(ctx.wallet.publicKey.toBase58());
    expect(bal).toBe(1_000_000_000_000n);
    const md = decodeMetadata(account(ctx.svm, metadataPda(mint.publicKey)).data);
    expect(md).toMatchObject({ name: "OZRAN Test", symbol: "OZT", uri: "https://example.com/m.json", isMutable: true, updateAuthority: ctx.wallet.publicKey.toBase58() });
  });

  it("revokes mint and freeze authorities and makes metadata immutable only when opted in", () => {
    const { mint, info } = create(ctx.svm, ctx.wallet, { ...basePlan("SPL_TOKEN"), revokeMint: true, revokeFreeze: true, immutableMetadata: true });
    expect(info.mintAuthority).toBeNull();
    expect(info.freezeAuthority).toBeNull();
    expect(decodeMetadata(account(ctx.svm, metadataPda(mint.publicKey)).data).isMutable).toBe(false);
  });

  it("charges the platform fee to the configured treasury", () => {
    const treasury = Keypair.generate().publicKey;
    create(ctx.svm, ctx.wallet, { ...basePlan("SPL_TOKEN"), fee: { lamports: 50_000_000n, treasury: treasury.toBase58() } });
    expect(ctx.svm.getBalance(address(treasury.toBase58()))).toBe(50_000_000n);
  });

  it("supports later management: metadata update and authority revocation", () => {
    const { mint } = create(ctx.svm, ctx.wallet, basePlan("SPL_TOKEN"));
    send(ctx.svm, [updateMetadataV2Instruction({ mint: mint.publicKey, updateAuthority: ctx.wallet.publicKey, data: { name: "Renamed", symbol: "OZT2", uri: "https://example.com/2.json" } })], ctx.wallet);
    expect(decodeMetadata(account(ctx.svm, metadataPda(mint.publicKey)).data)).toMatchObject({ name: "Renamed", symbol: "OZT2" });
    send(ctx.svm, [buildRevokeAuthorityInstruction("SPL_TOKEN", mint.publicKey, ctx.wallet.publicKey, "mint")], ctx.wallet);
    const acc = account(ctx.svm, mint.publicKey);
    expect(unpackMint(mint.publicKey, { data: acc.data, owner: acc.owner, lamports: 0, executable: false }).mintAuthority).toBeNull();
  });
});

describe("Token creation in LiteSVM — Token-2022 with metadata extension", () => {
  let ctx: ReturnType<typeof setup>;
  beforeAll(() => { ctx = setup(); });

  it("creates a Token-2022 mint with embedded metadata", () => {
    const { mint, info, acc, bal } = create(ctx.svm, ctx.wallet, basePlan("TOKEN_2022"));
    expect(acc.owner.toBase58()).toBe(TOKEN_2022_PROGRAM_ID.toBase58());
    expect(info.supply).toBe(1_000_000_000_000n);
    expect(bal).toBe(1_000_000_000_000n);
    // TLV: metadata is stored after the mint + extensions; find it via the library unpacker.
    const tlvStart = acc.data.indexOf(Buffer.from("OZRAN Test")) - 4 - 64;
    const md = unpackTokenMetadata(acc.data.subarray(tlvStart));
    expect(md).toMatchObject({ name: "OZRAN Test", symbol: "OZT", uri: "https://example.com/m.json" });
    expect(md.mint.toBase58()).toBe(mint.publicKey.toBase58());
    expect(md.updateAuthority?.toBase58()).toBe(ctx.wallet.publicKey.toBase58());
  });

  it("removes the metadata update authority when immutability is requested", () => {
    const { acc, info } = create(ctx.svm, ctx.wallet, { ...basePlan("TOKEN_2022"), immutableMetadata: true, revokeMint: true, revokeFreeze: true });
    const md = unpackTokenMetadata(acc.data.subarray(acc.data.indexOf(Buffer.from("OZRAN Test")) - 4 - 64));
    expect(md.updateAuthority).toBeUndefined();
    expect(info.mintAuthority).toBeNull();
    expect(info.freezeAuthority).toBeNull();
  });
});
