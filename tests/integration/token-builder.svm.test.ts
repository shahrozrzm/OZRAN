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
import { getMint, unpackMint, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getTokenMetadata, AccountLayout, getAssociatedTokenAddressSync, getMetadataPointerState, createInitializeMetadataPointerInstruction, createMintToInstruction } from "@solana/spl-token";
import { OZRN_SYMBOL, TOKENOMICS } from "@/lib/ozrn";
import { unpack as unpackTokenMetadata } from "@solana/spl-token-metadata";
import { buildCreateTokenInstructions, buildMakeImmutableInstructions, buildMintMoreInstructions, buildRevokeAuthorityInstruction, mintAccountSize, type TokenPlan } from "@/lib/solana/token-builder";
import { creationAccountSizes, creationCost, METAPLEX_FEE_LAMPORTS } from "@/lib/solana/creation-cost";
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

function create(svm: LiteSVM, wallet: Keypair, plan: TokenPlan, ixsFor?: (mint: Keypair, rent: number) => ReturnType<typeof buildCreateTokenInstructions>) {
  const mint = Keypair.generate();
  const { rentBytes } = mintAccountSize(plan, mint.publicKey, wallet.publicKey);
  const rent = Number(svm.minimumBalanceForRentExemption(BigInt(rentBytes)));
  send(svm, ixsFor ? ixsFor(mint, rent) : buildCreateTokenInstructions(plan, { wallet: wallet.publicKey, mint: mint.publicKey }, rent), wallet, mint);
  const programId = plan.program === "TOKEN_2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const acc = account(svm, mint.publicKey);
  const info = unpackMint(mint.publicKey, { data: acc.data, owner: acc.owner, lamports: Number(acc.lamports), executable: false }, programId);
  const ata = getAssociatedTokenAddressSync(mint.publicKey, wallet.publicKey, false, programId);
  const bal = AccountLayout.decode(account(svm, ata).data.subarray(0, AccountLayout.span)).amount;
  return { mint, info, acc, bal, programId };
}

/** What a creation really took from the wallet, next to what the cost table says for the same plan (CR-09). */
function paidAndShown(svm: LiteSVM, wallet: Keypair, plan: TokenPlan, network: "devnet" | "mainnet" = "devnet") {
  const balance = () => svm.getBalance(address(wallet.publicKey.toBase58()))!;
  const before = balance();
  const { mint } = create(svm, wallet, plan, (m, r) => buildCreateTokenInstructions(plan, { wallet: wallet.publicKey, mint: m.publicKey }, r, network));
  const rent = creationAccountSizes(plan, mint.publicKey, wallet.publicKey).reduce((sum, size) => sum + svm.minimumBalanceForRentExemption(BigInt(size)), 0n);
  return { paid: before - balance(), cost: creationCost(plan.program, rent, plan.fee?.lamports ?? 0n, network), mint };
}
const paidFee = () => ({ lamports: 50_000_000n, treasury: Keypair.generate().publicKey.toBase58() });

/** The real thing in one transaction: what the owner signs on the day $OZRN is made, with the numbers of the plan. */
describe.skipIf(!hasMpl)("$OZRN as planned", () => {
  it.each([6, 9])("makes exactly the planned supply with %i decimals, and nobody can add, freeze or rename", (decimals) => {
    const { svm, wallet } = setup();
    const plan: TokenPlan = {
      program: "SPL_TOKEN", name: "OZRAN", symbol: OZRN_SYMBOL, uri: `https://ozran.ir/api/tokens/metadata/${"c".repeat(25)}`, decimals,
      supplyBaseUnits: BigInt(TOKENOMICS.supply) * 10n ** BigInt(decimals), revokeMint: true, revokeFreeze: true, immutableMetadata: true,
    };
    const { mint, info, bal } = create(svm, wallet, plan, (k, r) => buildCreateTokenInstructions(plan, { wallet: wallet.publicKey, mint: k.publicKey }, r, "mainnet"));
    expect([info.supply, bal]).toEqual([plan.supplyBaseUnits, plan.supplyBaseUnits]);
    expect([info.mintAuthority, info.freezeAuthority]).toEqual([null, null]);
    const md = decodeMetadata(account(svm, metadataPda(mint.publicKey)).data)!;
    expect(md).toMatchObject({ name: "OZRAN", symbol: "OZRN", uri: plan.uri, isMutable: false });
    expect(() => send(svm, [createMintToInstruction(mint.publicKey, getAssociatedTokenAddressSync(mint.publicKey, wallet.publicKey), wallet.publicKey, 1n)], wallet)).toThrow(/tx failed/);
  });
});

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

  it("takes from the wallet exactly what the cost table shows: deposits, two signatures, the Metaplex fee and ours", () => {
    const { paid, cost, mint } = paidAndShown(ctx.svm, ctx.wallet, { ...basePlan("SPL_TOKEN"), revokeMint: true, revokeFreeze: true, immutableMetadata: true, fee: paidFee() });
    expect(paid).toBe(cost.total);
    expect(cost).toMatchObject({ network: 10_000n, metaplex: 10_000_000n, platform: 50_000_000n });
    // On Mainnet the priority fee is part of the network row (BUG-121).
    const main = paidAndShown(ctx.svm, ctx.wallet, { ...basePlan("SPL_TOKEN"), fee: paidFee() }, "mainnet");
    expect(main.paid).toBe(main.cost.total);
    expect(main.cost.network).toBe(30_000n);
    const metadata = account(ctx.svm, metadataPda(mint.publicKey));
    expect(metadata.lamports - ctx.svm.minimumBalanceForRentExemption(BigInt(metadata.data.length))).toBe(METAPLEX_FEE_LAMPORTS);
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

  it.each([
    ["short texts", {}],
    ["the longest texts", { name: "N".repeat(32), symbol: "S".repeat(10), uri: "https://example.com/" + "u".repeat(180) }],
  ])("takes from the wallet exactly what the cost table shows, without a Metaplex fee: %s", (_label, texts) => {
    const { paid, cost } = paidAndShown(ctx.svm, ctx.wallet, { ...basePlan("TOKEN_2022"), ...texts, immutableMetadata: true, fee: paidFee() });
    expect(paid).toBe(cost.total);
    expect(cost).toMatchObject({ network: 10_000n, metaplex: 0n, platform: 50_000_000n });
  });

  it("removes the metadata update authority when immutability is requested", () => {
    const { acc, info } = create(ctx.svm, ctx.wallet, { ...basePlan("TOKEN_2022"), immutableMetadata: true, revokeMint: true, revokeFreeze: true });
    const md = unpackTokenMetadata(acc.data.subarray(acc.data.indexOf(Buffer.from("OZRAN Test")) - 4 - 64));
    expect(md.updateAuthority).toBeUndefined();
    expect(info.mintAuthority).toBeNull();
    expect(info.freezeAuthority).toBeNull();
  });
});

describe("Token-2022 sizing, metadata pointer and minting more", () => {
  let ctx: ReturnType<typeof setup>;
  beforeAll(() => { ctx = setup(); });
  const unpack = (acc: ReturnType<typeof account>, mint: PublicKey) => unpackMint(mint, { data: acc.data, owner: acc.owner, lamports: Number(acc.lamports), executable: false }, TOKEN_2022_PROGRAM_ID);

  it.each([
    ["maximum-length name, symbol and URI", { name: "N".repeat(32), symbol: "S".repeat(10), uri: "https://example.com/" + "u".repeat(180) }],
    ["a multi-byte Unicode name", { name: "توکن آزمایشی ✓", symbol: "اوز" }],
  ])("funds exactly the final account size for %s", (_l, o) => {
    const plan = { ...basePlan("TOKEN_2022"), ...o };
    const { mint, acc } = create(ctx.svm, ctx.wallet, plan);
    const { rentBytes } = mintAccountSize(plan, mint.publicKey, ctx.wallet.publicKey);
    expect(acc.data.length).toBe(rentBytes);
    expect(acc.lamports).toBeGreaterThanOrEqual(ctx.svm.minimumBalanceForRentExemption(BigInt(acc.data.length)));
  });

  it("keeps the pointer on the mint, with the creator as authority unless metadata is immutable", () => {
    const kept = create(ctx.svm, ctx.wallet, basePlan("TOKEN_2022"));
    const p1 = getMetadataPointerState(unpack(kept.acc, kept.mint.publicKey))!;
    expect(p1.metadataAddress?.toBase58()).toBe(kept.mint.publicKey.toBase58());
    expect(p1.authority?.toBase58()).toBe(ctx.wallet.publicKey.toBase58());
    const locked = create(ctx.svm, ctx.wallet, { ...basePlan("TOKEN_2022"), immutableMetadata: true });
    const p2 = getMetadataPointerState(unpack(locked.acc, locked.mint.publicKey))!;
    expect(p2.metadataAddress?.toBase58()).toBe(locked.mint.publicKey.toBase58());
    expect(p2.authority).toBeNull();
  });

  it("locks a token made before this fix (pointer authority still held) by removing both authorities", () => {
    const plan = basePlan("TOKEN_2022");
    // The old builder: pointer authority = creator, metadata mutable.
    const { mint } = create(ctx.svm, ctx.wallet, plan, (m, rent) => {
      const ixs = buildCreateTokenInstructions(plan, { wallet: ctx.wallet.publicKey, mint: m.publicKey }, rent);
      const i = ixs.findIndex((x) => x.programId.equals(TOKEN_2022_PROGRAM_ID));
      ixs[i] = createInitializeMetadataPointerInstruction(m.publicKey, ctx.wallet.publicKey, m.publicKey, TOKEN_2022_PROGRAM_ID);
      return ixs;
    });
    send(ctx.svm, buildMakeImmutableInstructions("TOKEN_2022", mint.publicKey, ctx.wallet.publicKey, { update: true, pointer: true }), ctx.wallet);
    const acc = account(ctx.svm, mint.publicKey);
    expect(getMetadataPointerState(unpack(acc, mint.publicKey))!.authority).toBeNull();
    const md = unpackTokenMetadata(acc.data.subarray(acc.data.indexOf(Buffer.from("OZRAN Test")) - 4 - 64));
    expect(md.updateAuthority).toBeUndefined();
  });

  it.each(["SPL_TOKEN", "TOKEN_2022"] as const)("mints more %s supply to the creator, and refuses once the authority is revoked", (program) => {
    if (program === "SPL_TOKEN" && !hasMpl) return;
    const { mint, programId } = create(ctx.svm, ctx.wallet, basePlan(program));
    send(ctx.svm, buildMintMoreInstructions(program, mint.publicKey, ctx.wallet.publicKey, 500n, 6, 1_000_000_000_000n), ctx.wallet);
    const after = account(ctx.svm, mint.publicKey);
    expect(unpackMint(mint.publicKey, { data: after.data, owner: after.owner, lamports: 0, executable: false }, programId).supply).toBe(1_000_000_000_500n);
    const ata = getAssociatedTokenAddressSync(mint.publicKey, ctx.wallet.publicKey, false, programId);
    expect(AccountLayout.decode(account(ctx.svm, ata).data.subarray(0, AccountLayout.span)).amount).toBe(1_000_000_000_500n);
    // Someone else cannot mint.
    const other = Keypair.generate();
    ctx.svm.airdrop(address(other.publicKey.toBase58()), lamports(1_000_000_000n));
    expect(() => send(ctx.svm, buildMintMoreInstructions(program, mint.publicKey, other.publicKey, 1n, 6, 0n), other)).toThrow(/tx failed/);
    // After revoking, nobody can mint.
    send(ctx.svm, [buildRevokeAuthorityInstruction(program, mint.publicKey, ctx.wallet.publicKey, "mint")], ctx.wallet);
    expect(() => send(ctx.svm, buildMintMoreInstructions(program, mint.publicKey, ctx.wallet.publicKey, 1n, 6, 0n), ctx.wallet)).toThrow(/tx failed/);
  });

  it("refuses wrong decimals and a supply overflow before anything is sent", () => {
    const { mint } = create(ctx.svm, ctx.wallet, basePlan("TOKEN_2022"));
    expect(() => send(ctx.svm, buildMintMoreInstructions("TOKEN_2022", mint.publicKey, ctx.wallet.publicKey, 1n, 9, 0n), ctx.wallet)).toThrow(/tx failed/);
    expect(() => buildMintMoreInstructions("TOKEN_2022", mint.publicKey, ctx.wallet.publicKey, 2n, 6, 18_446_744_073_709_551_614n)).toThrow(/maximum/);
    expect(() => buildMintMoreInstructions("TOKEN_2022", mint.publicKey, ctx.wallet.publicKey, 0n, 6, 0n)).toThrow(/positive/);
  });
});
