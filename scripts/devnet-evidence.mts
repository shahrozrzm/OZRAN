/**
 * Devnet evidence run for token creation (DEVNET ONLY — refuses any other cluster).
 *
 * Uses the app's own instruction builders to send real transactions with a throwaway devnet wallet, then reads the
 * accounts back from the chain and checks them independently. Prints every signature so it can be put in
 * docs/EVIDENCE.md. Needs ~0.3 devnet SOL (two 0.05 SOL creation fees go to the devnet treasury).
 *
 *   npx tsx scripts/devnet-evidence.mts <path-to-devnet-keypair.json>
 */
import fs from "node:fs";
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { AccountLayout, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, getMetadataPointerState, unpackMint } from "@solana/spl-token";
import { unpack as unpackTokenMetadata } from "@solana/spl-token-metadata";
import { buildCreateTokenInstructions, buildMakeImmutableInstructions, buildMintMoreInstructions, buildRevokeAuthorityInstruction, mintAccountSize, type TokenPlan } from "../src/lib/solana/token-builder";
import { decodeMetadata, metadataPda } from "../src/lib/solana/metaplex";

const RPC = "https://api.devnet.solana.com";
const TREASURY = "Er6D2qSJnEwhyB93H8643j3Qd1Ayu3id8sQZcGyA4n4o"; // OZRAN's devnet fee treasury
const FEE = 50_000_000n;

const file = process.argv[2];
if (!file) throw new Error("usage: npx tsx scripts/devnet-evidence.mts <devnet-keypair.json>");
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));
const c = new Connection(RPC, "confirmed");
const genesis = await c.getGenesisHash();
if (genesis !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("Not devnet: refusing to run");

const results: string[] = [];
const check = (label: string, cond: boolean) => { results.push(`${cond ? "PASS" : "FAIL"}  ${label}`); if (!cond) process.exitCode = 1; };
async function send(label: string, ixs: Transaction["instructions"], ...signers: Keypair[]) {
  const sig = await sendAndConfirmTransaction(c, new Transaction().add(...ixs), [payer, ...signers], { commitment: "confirmed" });
  results.push(`tx    ${label}: ${sig}`);
  return sig;
}
const mintInfo = async (mint: PublicKey, programId: PublicKey) => { const a = (await c.getAccountInfo(mint, "confirmed"))!; return { a, m: unpackMint(mint, a, programId) }; };

console.log("wallet", payer.publicKey.toBase58(), "balance", (await c.getBalance(payer.publicKey)) / 1e9, "SOL");
const base = (program: TokenPlan["program"]): TokenPlan => ({
  program, name: `OZRAN Evidence ${program === "TOKEN_2022" ? "T22" : "SPL"}`, symbol: "OZEV", uri: "https://ozran.nova-eb45ca.workers.dev/api/tokens/metadata/evidence",
  decimals: 6, supplyBaseUnits: 1_000_000_000n, revokeMint: false, revokeFreeze: true, immutableMetadata: false, fee: { lamports: FEE, treasury: TREASURY },
});

for (const program of ["SPL_TOKEN", "TOKEN_2022"] as const) {
  const programId = program === "TOKEN_2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const plan = base(program);
  const mint = Keypair.generate();
  const { rentBytes } = mintAccountSize(plan, mint.publicKey, payer.publicKey);
  const rent = await c.getMinimumBalanceForRentExemption(rentBytes);
  const before = BigInt(await c.getBalance(new PublicKey(TREASURY)));
  const sig = await send(`${program} create ${mint.publicKey.toBase58()}`, buildCreateTokenInstructions(plan, { wallet: payer.publicKey, mint: mint.publicKey }, rent), mint);
  const tx = await c.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const ti = tx!.transaction.message.staticAccountKeys.findIndex((k) => k.toBase58() === TREASURY);
  check(`${program}: treasury received exactly 0.05 SOL in the creation transaction`, ti >= 0 && BigInt(tx!.meta!.postBalances[ti] - tx!.meta!.preBalances[ti]) === FEE);
  check(`${program}: treasury balance grew by the fee`, BigInt(await c.getBalance(new PublicKey(TREASURY))) - before >= FEE);

  const { a, m } = await mintInfo(mint.publicKey, programId);
  check(`${program}: owned by the right token program`, a.owner.equals(programId));
  check(`${program}: supply and decimals`, m.supply === plan.supplyBaseUnits && m.decimals === 6);
  check(`${program}: mint authority kept, freeze authority revoked`, m.mintAuthority?.equals(payer.publicKey) === true && m.freezeAuthority === null);
  const ata = getAssociatedTokenAddressSync(mint.publicKey, payer.publicKey, false, programId);
  check(`${program}: full supply in the creator's account`, AccountLayout.decode((await c.getAccountInfo(ata))!.data.subarray(0, AccountLayout.span)).amount === plan.supplyBaseUnits);
  if (program === "TOKEN_2022") {
    check("TOKEN_2022: account data length equals the funded size", a.data.length === rentBytes);
    check("TOKEN_2022: rent-exempt", a.lamports >= (await c.getMinimumBalanceForRentExemption(a.data.length)));
    const ptr = getMetadataPointerState(m)!;
    check("TOKEN_2022: metadata pointer points to the mint", ptr.metadataAddress?.equals(mint.publicKey) === true);
    const md = unpackTokenMetadata(a.data.subarray(a.data.indexOf(Buffer.from(plan.name)) - 4 - 64));
    check("TOKEN_2022: embedded metadata name/symbol/uri", md.name === plan.name && md.symbol === plan.symbol && md.uri === plan.uri);
  } else {
    const md = decodeMetadata((await c.getAccountInfo(metadataPda(mint.publicKey)))!.data);
    check("SPL_TOKEN: Metaplex metadata name/symbol/uri", md.name === plan.name && md.symbol === plan.symbol && md.uri === plan.uri);
  }

  await send(`${program} mint more 500`, buildMintMoreInstructions(program, mint.publicKey, payer.publicKey, 500n, 6, m.supply));
  check(`${program}: mint more increased supply by exactly 500`, (await mintInfo(mint.publicKey, programId)).m.supply === plan.supplyBaseUnits + 500n);

  await send(`${program} make metadata immutable`, buildMakeImmutableInstructions(program, mint.publicKey, payer.publicKey, { update: true, pointer: program === "TOKEN_2022" }));
  if (program === "TOKEN_2022") {
    const after = await mintInfo(mint.publicKey, programId);
    check("TOKEN_2022: pointer authority removed by make-immutable", getMetadataPointerState(after.m)!.authority === null);
  } else {
    check("SPL_TOKEN: metadata immutable", decodeMetadata((await c.getAccountInfo(metadataPda(mint.publicKey)))!.data).isMutable === false);
  }

  await send(`${program} revoke mint authority`, [buildRevokeAuthorityInstruction(program, mint.publicKey, payer.publicKey, "mint")]);
  check(`${program}: mint authority revoked`, (await mintInfo(mint.publicKey, programId)).m.mintAuthority === null);
  let refused = false;
  try { await send(`${program} mint after revoke (must fail)`, buildMintMoreInstructions(program, mint.publicKey, payer.publicKey, 1n, 6, 0n)); } catch { refused = true; }
  check(`${program}: minting after revoke is refused by the chain`, refused);
}

console.log(results.join("\n"));
