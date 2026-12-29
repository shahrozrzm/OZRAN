/**
 * Live DEVNET end-to-end run of the deployed launchpad sale program (Phase 3 evidence). Devnet SOL only.
 * Run by the "Devnet evidence" workflow (mode=launchpad).
 *
 * Sale A (succeeds): create → contribute → guardian pause → contribution refused while paused → resume →
 *   contribute again → wait for the end → finalize (unsold tokens return) → claim → sweep a stray deposit → close the record.
 * Sale B (fails):    create → contribute below the soft cap → creator cancels → refund → reclaim deposit → close record.
 *
 * Attacks (simulated by the RPC node, never sent): a throwaway ATTACKER key swaps accounts in real instructions:
 *   another wallet's contribution record, itself as treasury or creator. Each counts only if the launchpad program
 *   itself rejects it (its "failed" line appears in the logs), not if the transaction fails for some other reason.
 *
 * The devnet deployer is the creator and guardian. A throwaway CONTRIBUTOR and a throwaway TREASURY key are made in
 * this run and never stored; the contributor's leftover SOL is sent back at the end. Every step uses the app's own
 * builders (src/lib/launchpad/program.ts) and is checked by reading the accounts back from the chain.
 * Usage: npx tsx scripts/launchpad-devnet-e2e.ts <devnetRpcUrl> <creatorKeypairFile>
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  MINT_SIZE, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction, createInitializeMint2Instruction, createMintToInstruction, createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  buildCancel, buildClaim, buildCloseContribution, buildContribute, buildFinalize, buildInitializeSale, buildReclaimDeposit, buildRefund,
  LAUNCHPAD_PROGRAM_ID, buildRenounceGuardian, buildSetPaused, buildSweep, contributionPda, decodeContribution, decodeSale, tokenVaultPda, type SaleParams,
} from "../src/lib/launchpad/program";

const [rpc, keyFile] = process.argv.slice(2);
if (!rpc || !keyFile || !/devnet/.test(rpc)) throw new Error("usage: launchpad-devnet-e2e.ts <devnetRpcUrl> <creatorKeypairFile> (devnet only)");
const SOL = 1_000_000_000n;
const link = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label: string, ok: boolean) => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); if (!ok) failed = true; };

async function main() {
  const c = new Connection(rpc, "confirmed");
  if ((await c.getGenesisHash()) !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("Not devnet: refusing to run");
  const creator = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyFile, "utf8")) as number[]));
  const contributor = Keypair.generate();
  const treasury = Keypair.generate();
  const step = async (name: string, ixs: TransactionInstruction[], signers: Keypair[]) => {
    const sig = await sendAndConfirmTransaction(c, new Transaction().add(...ixs), signers, { commitment: "confirmed" });
    console.log(`tx    ${name}: ${link(sig)}`);
    return sig;
  };
  const refused = async (name: string, ixs: TransactionInstruction[], signers: Keypair[], code: string) => {
    try { await sendAndConfirmTransaction(c, new Transaction().add(...ixs), signers, { commitment: "confirmed", skipPreflight: false }); return false; }
    catch (e) { const logs = String((e as { logs?: string[] }).logs ?? e); const ok = logs.includes(code); console.log(`      ${name} refused (${ok ? code : "other error"})`); return ok; }
  };
  /** Expects the launchpad program itself to reject the transaction (simulation only). `expect` lists acceptable
   *  Anchor error names; empty means any error raised by the program. */
  const attack = async (name: string, ixs: TransactionInstruction[], signers: Keypair[], expect: string[]) => {
    try { await sendAndConfirmTransaction(c, new Transaction().add(...ixs), signers, { commitment: "confirmed" }); console.log(`      ${name}: ACCEPTED`); return false; }
    catch (e) {
      const logs = ((e as { logs?: string[] }).logs ?? []).join("\n");
      const byProgram = logs.includes(`Program ${LAUNCHPAD_PROGRAM_ID} failed`);
      const code = /Error Code: (\w+)/.exec(logs)?.[1] ?? (byProgram ? "program error" : String(e).slice(0, 160));
      console.log(`      ${name}: refused${byProgram ? " by the program" : " (NOT by the program)"} (${code})`);
      return byProgram && (expect.length === 0 || expect.includes(code));
    }
  };
  /** The same instructions with some accounts replaced: what a malicious client could sign and send. */
  const swap = (ixs: TransactionInstruction[], pairs: [PublicKey, PublicKey][]) => ixs.map((ix) => new TransactionInstruction({
    programId: ix.programId, data: ix.data,
    keys: ix.keys.map((k) => { const p = pairs.find(([from]) => from.equals(k.pubkey)); return p ? { ...k, pubkey: p[1] } : k; }),
  }));
  const attacker = Keypair.generate();
  const sale = async (a: PublicKey) => decodeSale(a, (await c.getAccountInfo(a, "confirmed"))!.data)!;
  const tokens = async (a: PublicKey) => BigInt((await c.getTokenAccountBalance(a, "confirmed").catch(() => ({ value: { amount: "0" } }))).value.amount);
  const contribution = async (s: PublicKey) => { const a = await c.getAccountInfo(contributionPda(s, contributor.publicKey), "confirmed"); return a ? decodeContribution(a.data) : null; };

  console.log(`Creator/guardian ${creator.publicKey.toBase58()}  balance ${(await c.getBalance(creator.publicKey)) / 1e9} SOL`);
  console.log(`Contributor (this run only) ${contributor.publicKey.toBase58()}  treasury (this run only) ${treasury.publicKey.toBase58()}`);

  // Token: 100,000 tokens (6 decimals) held by the creator.
  const mint = Keypair.generate();
  const creatorAta = getAssociatedTokenAddressSync(mint.publicKey, creator.publicKey);
  await step("token + fund contributor", [
    SystemProgram.createAccount({ fromPubkey: creator.publicKey, newAccountPubkey: mint.publicKey, lamports: await c.getMinimumBalanceForRentExemption(MINT_SIZE), space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
    createInitializeMint2Instruction(mint.publicKey, 6, creator.publicKey, null),
    createAssociatedTokenAccountIdempotentInstruction(creator.publicKey, creatorAta, creator.publicKey, mint.publicKey),
    createMintToInstruction(mint.publicKey, creatorAta, creator.publicKey, 100_000_000_000n),
    SystemProgram.transfer({ fromPubkey: creator.publicKey, toPubkey: contributor.publicKey, lamports: 100_000_000 }),
    SystemProgram.transfer({ fromPubkey: creator.publicKey, toPubkey: attacker.publicKey, lamports: 20_000_000 }),
  ], [creator, mint]);
  console.log(`Attacker (this run only) ${attacker.publicKey.toBase58()}`);

  // 1 lamport buys 1,000 base units: the 0.05 SOL hard cap needs 50,000 tokens in the vault.
  const params = (endIn: number): SaleParams => {
    const now = Math.floor(Date.now() / 1000);
    return { rateNum: 1000n, rateDen: 1n, softCap: SOL / 50n, hardCap: SOL / 20n, minContribution: SOL / 100n, maxPerWallet: SOL / 20n, startTs: now - 5, endTs: now + endIn, tgeBps: 10_000, cliffSeconds: 0, vestingSeconds: 0 };
  };
  const baseId = BigInt(Date.now());

  // ---------------------------------------------------------------- Sale A: succeeds
  console.log("\n## Sale A (succeeds)");
  const a = buildInitializeSale({ creator: creator.publicKey, tokenMint: mint.publicKey, treasury: treasury.publicKey, saleId: baseId, params: params(75), guardian: creator.publicKey });
  const creatorBefore = await tokens(creatorAta);
  await step("A create sale (deposits 50,000 tokens)", a.ixs, [creator]);
  let sA = await sale(a.sale);
  check("A: 50,000 tokens moved into the sale's vault", (await tokens(tokenVaultPda(a.sale))) === 50_000_000_000n && creatorBefore - (await tokens(creatorAta)) === 50_000_000_000n);
  check("A: guardian recorded", sA.guardian?.equals(creator.publicKey) === true);

  await step("A contribute 0.02 SOL", buildContribute({ contributor: contributor.publicKey, sale: a.sale, lamports: SOL / 50n }), [contributor]);
  await step("A guardian pause", buildSetPaused({ guardian: creator.publicKey, sale: a.sale, paused: true }), [creator]);
  check("A: contribution refused while paused", await refused("A contribute while paused", buildContribute({ contributor: contributor.publicKey, sale: a.sale, lamports: SOL / 100n }), [contributor], "ContributionsPaused"));
  check("A: a stranger cannot pause", await refused("A pause by stranger", buildSetPaused({ guardian: contributor.publicKey, sale: a.sale, paused: true }), [contributor], "NotGuardian"));
  check("A: guardian cannot renounce while paused", await refused("A renounce while paused", buildRenounceGuardian({ guardian: creator.publicKey, sale: a.sale }), [creator], "RenounceWhilePaused"));
  check("A: a stranger cannot renounce the guardian", await refused("A renounce by stranger", buildRenounceGuardian({ guardian: contributor.publicKey, sale: a.sale }), [contributor], "NotGuardian"));
  await step("A guardian resume", buildSetPaused({ guardian: creator.publicKey, sale: a.sale, paused: false }), [creator]);
  await step("A contribute 0.01 SOL", buildContribute({ contributor: contributor.publicKey, sale: a.sale, lamports: SOL / 100n }), [contributor]);
  sA = await sale(a.sale);
  check("A: total raised 0.03 SOL from 1 contributor", sA.totalRaised === (3n * SOL) / 100n && sA.contributors === 1);
  check("A: attacker cannot contribute through the contributor's record", await attack("A attacker contributes via another record",
    swap(buildContribute({ contributor: attacker.publicKey, sale: a.sale, lamports: SOL / 100n }), [[contributionPda(a.sale, attacker.publicKey), contributionPda(a.sale, contributor.publicKey)]]), [attacker], ["ConstraintSeeds"]));
  check("A: finalize refused while running", await refused("A finalize early", buildFinalize({ payer: creator.publicKey, sale: sA }), [creator], "StillRunning"));

  const wait = sA.endTs - Math.floor(Date.now() / 1000) + 8;
  console.log(`      waiting ${wait}s for the sale to end`);
  await sleep(Math.max(0, wait) * 1000);
  const attackerWsol = getAssociatedTokenAddressSync(sA.quoteMint, attacker.publicKey, true);
  check("A: finalize cannot send the raised funds to the attacker", await attack("A finalize with attacker as treasury",
    swap(buildFinalize({ payer: attacker.publicKey, sale: sA }), [[treasury.publicKey, attacker.publicKey], [getAssociatedTokenAddressSync(sA.quoteMint, treasury.publicKey, true), attackerWsol]]), [attacker], []));
  const beforeFinalize = await tokens(creatorAta);
  await step("A finalize", buildFinalize({ payer: creator.publicKey, sale: sA }), [creator]);
  sA = await sale(a.sale);
  check("A: finalize returned the 20,000 unsold tokens to the creator", (await tokens(creatorAta)) - beforeFinalize === 20_000_000_000n);
  const treasuryWsol = getAssociatedTokenAddressSync(sA.quoteMint, treasury.publicKey, true);
  check("A: finalized; treasury received exactly the 0.03 SOL raised", sA.finalized && (await tokens(treasuryWsol)) === (3n * SOL) / 100n);

  check("A: attacker cannot claim the contributor's tokens", await attack("A attacker claims via the contributor's record",
    swap(buildClaim({ contributor: attacker.publicKey, sale: sA }), [[contributionPda(a.sale, attacker.publicKey), contributionPda(a.sale, contributor.publicKey)]]), [attacker], ["ConstraintSeeds"]));
  await step("A claim", buildClaim({ contributor: contributor.publicKey, sale: sA }), [contributor]);
  const contributorAta = getAssociatedTokenAddressSync(mint.publicKey, contributor.publicKey);
  check("A: contributor received 30,000 tokens", (await tokens(contributorAta)) === 30_000_000_000n);
  check("A: second claim refused", await refused("A claim again", buildClaim({ contributor: contributor.publicKey, sale: await sale(a.sale) }), [contributor], "NothingToClaim"));

  await step("A guardian renounces", buildRenounceGuardian({ guardian: creator.publicKey, sale: a.sale }), [creator]);
  check("A: guardian removed", (await sale(a.sale)).guardian === null);
  check("A: former guardian cannot pause any more", await refused("A pause after renounce", buildSetPaused({ guardian: creator.publicKey, sale: a.sale, paused: true }), [creator], "NotGuardian"));

  check("A: sweep refused while every token is owed", await refused("A sweep (nothing stray)", buildSweep({ payer: creator.publicKey, sale: await sale(a.sale) }), [creator], "NothingToSweep"));
  // Someone sends 1,000 tokens straight into the sale's vault by mistake: sweep returns exactly that surplus.
  await step("A stray 1,000 tokens sent into the vault", [createTransferCheckedInstruction(creatorAta, mint.publicKey, tokenVaultPda(a.sale), creator.publicKey, 1_000_000_000n, 6)], [creator]);
  check("A: sweep cannot send surplus to the attacker", await attack("A sweep with attacker as creator",
    swap(buildSweep({ payer: attacker.publicKey, sale: await sale(a.sale) }), [[creator.publicKey, attacker.publicKey], [creatorAta, getAssociatedTokenAddressSync(mint.publicKey, attacker.publicKey)]]), [attacker], []));
  const beforeSweep = await tokens(creatorAta);
  await step("A sweep stray tokens to the creator", buildSweep({ payer: creator.publicKey, sale: await sale(a.sale) }), [creator]);
  check("A: sweep returned exactly the 1,000 stray tokens; vault empty", (await tokens(creatorAta)) - beforeSweep === 1_000_000_000n && (await tokens(tokenVaultPda(a.sale))) === 0n);
  await step("A close contribution record", buildCloseContribution({ contributor: contributor.publicKey, sale: a.sale }), [contributor]);
  check("A: contribution record closed", (await contribution(a.sale)) === null);

  // ---------------------------------------------------------------- Sale B: fails, refunds
  console.log("\n## Sale B (cancelled, refunded)");
  const b = buildInitializeSale({ creator: creator.publicKey, tokenMint: mint.publicKey, treasury: treasury.publicKey, saleId: baseId + 1n, params: params(3600), guardian: null });
  await step("B create sale", b.ixs, [creator]);
  await step("B contribute 0.01 SOL", buildContribute({ contributor: contributor.publicKey, sale: b.sale, lamports: SOL / 100n }), [contributor]);
  check("B: a stranger cannot cancel", await attack("B cancel by stranger", buildCancel({ creator: attacker.publicKey, sale: b.sale }), [attacker], ["Unauthorized"]));
  await step("B creator cancels (below soft cap)", buildCancel({ creator: creator.publicKey, sale: b.sale }), [creator]);
  check("B: attacker cannot take the contributor's refund", await attack("B attacker refunds via the contributor's record",
    swap(buildRefund({ contributor: attacker.publicKey, sale: await sale(b.sale) }), [[contributionPda(b.sale, attacker.publicKey), contributionPda(b.sale, contributor.publicKey)]]), [attacker], ["ConstraintSeeds"]));
  check("B: a stranger cannot take the creator's deposit", await attack("B reclaim by stranger", buildReclaimDeposit({ creator: attacker.publicKey, sale: await sale(b.sale) }), [attacker], []));
  const solBefore = BigInt(await c.getBalance(contributor.publicKey, "confirmed"));
  await step("B refund", buildRefund({ contributor: contributor.publicKey, sale: await sale(b.sale) }), [contributor]);
  const solAfter = BigInt(await c.getBalance(contributor.publicKey, "confirmed"));
  check("B: contributor got the 0.01 SOL back (minus the fee)", solAfter - solBefore > SOL / 100n - 20_000n);
  check("B: second refund refused", await refused("B refund again", buildRefund({ contributor: contributor.publicKey, sale: await sale(b.sale) }), [contributor], "AlreadyRefunded"));
  const beforeReclaim = await tokens(creatorAta);
  await step("B creator reclaims the deposit", buildReclaimDeposit({ creator: creator.publicKey, sale: await sale(b.sale) }), [creator]);
  check("B: creator got the 50,000 deposited tokens back", (await tokens(creatorAta)) - beforeReclaim === 50_000_000_000n);
  await step("B close contribution record", buildCloseContribution({ contributor: contributor.publicKey, sale: b.sale }), [contributor]);
  check("B: contribution record closed", (await contribution(b.sale)) === null);

  // Return the throwaway keys' devnet SOL: unwrap the treasury's raised wSOL to the creator, then the contributor's rest.
  await step("return treasury wSOL", [createCloseAccountInstruction(treasuryWsol, creator.publicKey, treasury.publicKey)], [creator, treasury]);
  const left = await c.getBalance(contributor.publicKey, "confirmed");
  if (left > 5000) await step("return contributor SOL", [SystemProgram.transfer({ fromPubkey: contributor.publicKey, toPubkey: creator.publicKey, lamports: left - 5000 })], [contributor]);
  const aLeft = await c.getBalance(attacker.publicKey, "confirmed");
  if (aLeft > 5000) await step("return attacker SOL", [SystemProgram.transfer({ fromPubkey: attacker.publicKey, toPubkey: creator.publicKey, lamports: aLeft - 5000 })], [attacker]);
  check("attacker spent nothing: every attack was rejected in simulation", aLeft === 20_000_000);
  console.log(`\nSale A ${a.sale.toBase58()}\nSale B ${b.sale.toBase58()}\nToken ${mint.publicKey.toBase58()}`);
  console.log(failed ? "\nE2E FAILED" : "\nE2E OK");
  if (failed) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
