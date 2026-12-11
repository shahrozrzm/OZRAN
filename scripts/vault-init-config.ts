/**
 * Creates the trading-vault config on DEVNET (once). The admin is the signer (the devnet deployer), whose powers
 * are stop-only: pause all vaults of the config and revoke an executor key. Swap program: Raydium CPMM (devnet).
 * Usage (CI): npx tsx scripts/vault-init-config.ts <rpcUrl> <keypairFile> <programId>
 * The keypair file is read and never printed.
 * Stage C: also sets the OZRAN fee on automated trades (`set_fee`, at most 1 % on-chain) when FEE_TREASURY is given:
 * FEE_BPS (default 30 = 0.3 %) to the wallet FEE_TREASURY. Skipped when the stored fee already matches.
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";

const [rpc, keyFile, programIdArg] = process.argv.slice(2);
if (!rpc || !keyFile || !programIdArg) throw new Error("usage: vault-init-config.ts <rpcUrl> <keypairFile> <programId>");
if (!/devnet/.test(rpc)) throw new Error("devnet only");
const CPMM_DEVNET = new PublicKey("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb");
const WSOL = new PublicKey("So11111111111111111111111111111111111111112");

async function main() {
  const programId = new PublicKey(programIdArg);
  const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyFile, "utf8")) as number[]));
  const connection = new Connection(rpc, "confirmed");
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config"), admin.publicKey.toBuffer()], programId);
  if (await connection.getAccountInfo(config)) {
    console.log(`Config already exists: ${config.toBase58()} (admin ${admin.publicKey.toBase58()})`);
    await setFee(connection, programId, admin, config);
    return;
  }
  const disc = createHash("sha256").update("global:init_config").digest().subarray(0, 8);
  const data = Buffer.concat([disc, CPMM_DEVNET.toBuffer(), PublicKey.default.toBuffer(), WSOL.toBuffer()]);
  const ix = new TransactionInstruction({
    programId,
    keys: [
      { pubkey: admin.publicKey, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
  const sig = await sendAndConfirmTransaction(connection, new Transaction().add(ix), [admin], { commitment: "confirmed" });
  console.log(`Config created: ${config.toBase58()} (admin ${admin.publicKey.toBase58()})`);
  console.log(`Transaction: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
  await setFee(connection, programId, admin, config);
}

async function setFee(connection: Connection, programId: PublicKey, admin: Keypair, config: PublicKey) {
  const raw = process.env.FEE_TREASURY?.trim();
  if (!raw) { console.log("FEE_TREASURY not set: fee left as it is"); return; }
  const treasury = new PublicKey(raw);
  const feeBps = Number(process.env.FEE_BPS ?? 30);
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 100) throw new Error("FEE_BPS must be 0..100");
  const [feeConfig] = PublicKey.findProgramAddressSync([Buffer.from("fee"), config.toBuffer()], programId);
  const cur = await connection.getAccountInfo(feeConfig);
  if (cur && new PublicKey(cur.data.subarray(40, 72)).equals(treasury) && cur.data.readUInt16LE(72) === feeBps) {
    console.log(`Fee already set: ${feeBps} bps to ${treasury.toBase58()}`);
    return;
  }
  const disc = createHash("sha256").update("global:set_fee").digest().subarray(0, 8);
  const bps = Buffer.alloc(2); bps.writeUInt16LE(feeBps);
  const ix = new TransactionInstruction({
    programId,
    keys: [
      { pubkey: admin.publicKey, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: false },
      { pubkey: feeConfig, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([disc, treasury.toBuffer(), bps]),
  });
  const sig = await sendAndConfirmTransaction(connection, new Transaction().add(ix), [admin], { commitment: "confirmed" });
  console.log(`Fee set: ${feeBps} bps to ${treasury.toBase58()} (fee config ${feeConfig.toBase58()})`);
  console.log(`Transaction: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
