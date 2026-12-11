/**
 * R-5: Squads v4 upgrade-authority rehearsal on DEVNET, end to end, with a THROWAWAY program.
 *
 * OZRAN's own programs are not touched: this deploys a tiny throwaway program (scripts/rehearsal-program, which only
 * logs "rehearsal v1" or "rehearsal v2", SBPF v3) under a new program ID, then rehearses exactly what the Mainnet move will be:
 *   1. create a 2-of-3 Squads multisig with a time lock;
 *   2. move the program's upgrade authority to the multisig's vault;
 *   3. write the v2 binary to a buffer owned by the vault;
 *   4. propose the upgrade, show that one approval is not enough and that the time lock holds, approve with a second
 *      member, wait for the time lock, execute;
 *   5. check on chain that the program data holds v2, that calling the program now logs "rehearsal v2", and that the
 *      authority is still the vault;
 *   6. close the throwaway program through a second proposal, returning its rent to the payer.
 *
 * The three member keys exist only in this process (Devnet, throwaway); they are never printed or written to disk.
 * On Mainnet the members are the owner's hardware wallets (docs/MAINNET_DEPLOYMENT.md §3a) and nothing runs in CI.
 *
 * Usage (CI): npx tsx scripts/squads-devnet-rehearsal.ts <devnetRpcUrl> <payerKeypairFile> <v1.so> <v2.so>
 * Needs the Solana CLI (`solana`) on PATH.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as multisig from "@sqds/multisig";
import {
  Connection, Keypair, PublicKey, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY, SystemProgram, Transaction, TransactionInstruction, TransactionMessage,
  sendAndConfirmTransaction,
} from "@solana/web3.js";

const [rpc, payerFile, v1, v2] = process.argv.slice(2);
if (!rpc || !payerFile || !v1 || !v2 || !/devnet/.test(rpc)) throw new Error("usage: squads-devnet-rehearsal.ts <devnetRpcUrl> <payerKeypairFile> <v1.so> <v2.so> (devnet only)");

const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const TIME_LOCK_SECONDS = 20;
const { Permissions } = multisig.types;
const link = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const addr = (k: PublicKey) => `https://explorer.solana.com/address/${k.toBase58()}?cluster=devnet`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(path.join(tmpdir(), "squads-rehearsal-"));
const cli = (...args: string[]) => execFileSync("solana", [...args, "-u", rpc, "-k", payerFile], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const keyFile = (k: Keypair, name: string) => { const f = path.join(dir, name); writeFileSync(f, JSON.stringify(Array.from(k.secretKey)), { mode: 0o600 }); return f; };
let failed = false;
const check = (label: string, ok: boolean) => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); if (!ok) failed = true; };

async function refused(label: string, f: () => Promise<unknown>, reason: RegExp) {
  try { await f(); check(`${label} (should be refused)`, false); } catch (e) {
    const text = `${e instanceof Error ? e.message : String(e)}\n${((e as { logs?: string[] }).logs ?? []).join("\n")}`;
    check(`${label} is refused (${reason.source})`, reason.test(text));
    if (!reason.test(text)) console.log(text);
  }
}

async function main() {
  const connection = new Connection(rpc, "confirmed");
  if ((await connection.getGenesisHash()) !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("Not devnet: refusing to run");
  const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(payerFile, "utf8")) as number[]));
  console.log(`Payer ${payer.publicKey.toBase58()}: ${(await connection.getBalance(payer.publicKey)) / 1e9} SOL`);

  // 0. Binaries: the two builds of scripts/rehearsal-program.
  const [b1, b2] = [readFileSync(v1), readFileSync(v2)];
  if (b1.equals(b2)) throw new Error("v1 and v2 are the same binary");
  console.log(`Binaries: v1 ${b1.length} bytes, v2 ${b2.length} bytes`);

  // 1. Throwaway program, deployed with the payer as upgrade authority.
  const program = Keypair.generate();
  cli("program", "deploy", v1, "--program-id", keyFile(program, "program.json"), "--buffer", keyFile(Keypair.generate(), "buf1.json"),
    "--max-len", String(Math.max(b1.length, b2.length) + 1024), "--with-compute-unit-price", "1000", "--max-sign-attempts", "30");
  const [programData] = PublicKey.findProgramAddressSync([program.publicKey.toBuffer()], LOADER);
  console.log(`Throwaway program: ${addr(program.publicKey)}`);
  // Calls the program and returns what it logged.
  const call = async () => {
    for (let i = 0; i < 10; i++) {
      try {
        const sig = await sendAndConfirmTransaction(connection, new Transaction().add(new TransactionInstruction({ programId: program.publicKey, keys: [], data: Buffer.alloc(0) })), [payer], { commitment: "confirmed" });
        const tx = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
        return { sig, logs: (tx?.meta?.logMessages ?? []).join("\n") };
      } catch (e) { if (i === 9) throw e; await sleep(3000); } // a just-deployed program is callable from the next slot
    }
    throw new Error("unreachable");
  };
  const before = await call();
  console.log(`tx    call before the upgrade: ${link(before.sig)}`);
  check("the program logs \"rehearsal v1\" before the upgrade", before.logs.includes("rehearsal v1"));

  // 2. Multisig: 2-of-3, time lock, no config authority (changes need a member vote).
  const members = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
  // The proposal's rent is paid by the member who creates it (the SDK does not pass rentPayer on to it), so each member
  // gets a little Devnet SOL; what is left goes back to the payer at the end.
  const fund = new Transaction().add(...members.map((m) => SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: m.publicKey, lamports: 10_000_000 })));
  await sendAndConfirmTransaction(connection, fund, [payer], { commitment: "confirmed" });
  const createKey = Keypair.generate();
  const [multisigPda] = multisig.getMultisigPda({ createKey: createKey.publicKey });
  const [vault] = multisig.getVaultPda({ multisigPda, index: 0 });
  const [programConfig] = multisig.getProgramConfigPda({});
  const { treasury } = await multisig.accounts.ProgramConfig.fromAccountAddress(connection, programConfig);
  const created = await multisig.rpc.multisigCreateV2({
    connection, treasury, createKey, creator: payer, multisigPda, configAuthority: null, threshold: 2,
    members: members.map((m) => ({ key: m.publicKey, permissions: Permissions.all() })), timeLock: TIME_LOCK_SECONDS, rentCollector: null,
    sendOptions: { skipPreflight: false },
  });
  await connection.confirmTransaction(created, "confirmed");
  console.log(`tx    multisig created (2-of-3, time lock ${TIME_LOCK_SECONDS} s): ${link(created)}`);
  console.log(`      multisig ${addr(multisigPda)}  vault ${addr(vault)}`);

  // 3. Upgrade authority -> the multisig vault.
  console.log(cli("program", "set-upgrade-authority", program.publicKey.toBase58(), "--new-upgrade-authority", vault.toBase58(), "--skip-new-upgrade-authority-signer-check").trim());
  const authorityOf = async () => {
    const d = (await connection.getAccountInfo(programData, "confirmed"))!.data;
    return d[12] === 1 ? new PublicKey(d.subarray(13, 45)) : null;
  };
  check("upgrade authority is the multisig vault", (await authorityOf())?.equals(vault) === true);

  // 4. New binary in a buffer owned by the vault.
  const buffer = Keypair.generate();
  try {
    cli("program", "write-buffer", v2, "--buffer", keyFile(buffer, "buffer.json"), "--with-compute-unit-price", "1000", "--max-sign-attempts", "30", "--use-rpc");
  } catch (e) {
    // The CLI can resend a transaction that already landed and then report "already initialized". Go on only if the
    // buffer on chain holds exactly v2 and is still owned by the payer (buffer header: 4 + 1 + 32 bytes).
    const b = (await connection.getAccountInfo(buffer.publicKey, "confirmed"))?.data;
    const ok = !!b && b[4] === 1 && new PublicKey(b.subarray(5, 37)).equals(payer.publicKey) && b.subarray(37, 37 + b2.length).equals(b2);
    if (!ok) throw e;
    console.log("write-buffer reported an error after the buffer was written; the buffer holds v2, going on");
  }
  cli("program", "set-buffer-authority", buffer.publicKey.toBase58(), "--new-buffer-authority", vault.toBase58());

  // 5. Proposal: upgrade, signed by the vault (BPF upgradeable loader instruction 3 = Upgrade).
  const upgrade = new TransactionInstruction({
    programId: LOADER,
    keys: [
      { pubkey: programData, isSigner: false, isWritable: true },
      { pubkey: program.publicKey, isSigner: false, isWritable: true },
      { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: false, isWritable: true }, // spill: the buffer's rent goes back to the payer
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: vault, isSigner: true, isWritable: false },
    ],
    data: Buffer.from([3, 0, 0, 0]),
  });
  const propose = async (index: bigint, ix: TransactionInstruction, what: string) => {
    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    const msg = new TransactionMessage({ payerKey: vault, recentBlockhash: blockhash, instructions: [ix] });
    const t = await multisig.rpc.vaultTransactionCreate({ connection, feePayer: payer, multisigPda, transactionIndex: index, creator: members[0].publicKey, rentPayer: payer.publicKey, vaultIndex: 0, ephemeralSigners: 0, transactionMessage: msg, signers: [members[0]] });
    await connection.confirmTransaction(t, "confirmed");
    const p = await multisig.rpc.proposalCreate({ connection, feePayer: payer, creator: members[0], rentPayer: payer, multisigPda, transactionIndex: index });
    await connection.confirmTransaction(p, "confirmed");
    console.log(`tx    proposal #${index} (${what}): ${link(p)}`);
  };
  const approve = async (index: bigint, m: Keypair, n: number) => {
    const s = await multisig.rpc.proposalApprove({ connection, feePayer: payer, member: m, multisigPda, transactionIndex: index });
    await connection.confirmTransaction(s, "confirmed");
    console.log(`tx    approval ${n} of proposal #${index}: ${link(s)}`);
  };
  const execute = async (index: bigint) => {
    const s = await multisig.rpc.vaultTransactionExecute({ connection, feePayer: payer, multisigPda, transactionIndex: index, member: members[0].publicKey, signers: [members[0]], sendOptions: { skipPreflight: false } });
    await connection.confirmTransaction(s, "confirmed");
    return s;
  };

  await propose(1n, upgrade, "upgrade to the new binary");
  await approve(1n, members[0], 1);
  await refused("executing with 1 of 2 approvals", () => execute(1n), /InvalidProposalStatus/);
  await approve(1n, members[1], 2);
  await refused(`executing before the ${TIME_LOCK_SECONDS} s time lock`, () => execute(1n), /TimeLockNotReleased/);
  await sleep((TIME_LOCK_SECONDS + 10) * 1000);
  const done = await execute(1n);
  console.log(`tx    upgrade executed through the multisig: ${link(done)}`);

  // 6. On chain: the new binary runs, and the authority did not move.
  const pd = (await connection.getAccountInfo(programData, "confirmed"))!.data;
  check("program data now holds the new binary (byte for byte)", pd.subarray(45, 45 + b2.length).equals(b2));
  check("upgrade authority is still the multisig vault", (await authorityOf())?.equals(vault) === true);
  check("the payer alone can no longer upgrade (authority is not the payer)", !(await authorityOf())?.equals(payer.publicKey));
  const after = await call();
  console.log(`tx    call after the upgrade: ${link(after.sig)}`);
  check("the program logs \"rehearsal v2\" after the upgrade", after.logs.includes("rehearsal v2") && !after.logs.includes("rehearsal v1"));

  // 7. Clean up through the multisig too: close the throwaway program (loader instruction 5 = Close), rent to the payer.
  const close = new TransactionInstruction({
    programId: LOADER,
    keys: [
      { pubkey: programData, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: false, isWritable: true },
      { pubkey: vault, isSigner: true, isWritable: false },
      { pubkey: program.publicKey, isSigner: false, isWritable: true },
    ],
    data: Buffer.from([5, 0, 0, 0]),
  });
  await propose(2n, close, "close the throwaway program");
  await approve(2n, members[1], 1);
  await approve(2n, members[2], 2);
  await sleep((TIME_LOCK_SECONDS + 10) * 1000);
  const closed = await execute(2n);
  console.log(`tx    throwaway program closed through the multisig: ${link(closed)}`);
  check("program data account closed (rent returned)", (await connection.getAccountInfo(programData, "confirmed")) === null);

  for (const m of members) {
    const left = await connection.getBalance(m.publicKey, "confirmed");
    if (left > 0) {
      const back = new Transaction().add(SystemProgram.transfer({ fromPubkey: m.publicKey, toPubkey: payer.publicKey, lamports: left }));
      back.feePayer = payer.publicKey;
      await sendAndConfirmTransaction(connection, back, [payer, m], { commitment: "confirmed" });
    }
  }
  console.log(`Payer after: ${(await connection.getBalance(payer.publicKey)) / 1e9} SOL`);
  console.log(failed ? "REHEARSAL FAILED" : "REHEARSAL OK");
  if (failed) process.exitCode = 1;
}

main()
  .catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => rmSync(dir, { recursive: true, force: true }));
