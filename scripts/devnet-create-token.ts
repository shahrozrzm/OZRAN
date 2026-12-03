/**
 * End-to-end devnet check of the Token Creator: sign in with a throwaway keypair, prepare,
 * build with the same builder the UI uses, sign locally, send to devnet, and let the server verify.
 * Usage: tsx scripts/devnet-create-token.ts [baseUrl] [SPL_TOKEN|TOKEN_2022]
 * Needs devnet SOL: the script requests an airdrop (which the public faucet may rate-limit).
 */
import nacl from "tweetnacl";
import bs58 from "bs58";
import { Connection, Keypair, LAMPORTS_PER_SOL, Transaction } from "@solana/web3.js";
import { buildCreateTokenInstructions, mintAccountSize, type TokenPlan } from "../src/lib/solana/token-builder.ts";

const base = process.argv[2] ?? "http://localhost:3000";
const program = (process.argv[3] ?? "SPL_TOKEN") as TokenPlan["program"];
const headers = { "Content-Type": "application/json", Origin: base };
const conn = new Connection(process.env.DEVNET_RPC ?? "https://api.devnet.solana.com", "confirmed");

async function main() {
  const secret = process.env.DEVNET_SECRET ? bs58.decode(process.env.DEVNET_SECRET) : null;
  const wallet = secret ? Keypair.fromSecretKey(secret) : Keypair.generate();
  const address = wallet.publicKey.toBase58();
  console.log("wallet", address);
  if ((await conn.getBalance(wallet.publicKey)) < 0.05 * LAMPORTS_PER_SOL) {
    const sig = await conn.requestAirdrop(wallet.publicKey, LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
    console.log("airdrop ok");
  }

  const c = await fetch(`${base}/api/auth/wallet/challenge`, { method: "POST", headers, body: JSON.stringify({ address }) }).then((r) => r.json());
  const s = bs58.encode(nacl.sign.detached(new TextEncoder().encode(c.data.message), wallet.secretKey));
  const v = await fetch(`${base}/api/auth/wallet/verify`, { method: "POST", headers, body: JSON.stringify({ address, nonce: c.data.nonce, signature: s }) });
  const cookie = v.headers.get("set-cookie")!.split(";")[0];
  const H = { ...headers, cookie };

  const form = { network: "devnet", program, wallet: address, name: "OZRAN Devnet Test", symbol: "OZT", decimals: 6, supply: (1_000_000n * 10n ** 6n).toString(), description: "Devnet verification token", revokeMint: true, revokeFreeze: true, immutableMeta: false };
  const prep = await fetch(`${base}/api/tokens/prepare`, { method: "POST", headers: H, body: JSON.stringify(form) }).then((r) => r.json());
  if (!prep.ok) throw new Error(JSON.stringify(prep));
  console.log("prepared", prep.data.creationId, prep.data.uri);

  const mint = Keypair.generate();
  const plan: TokenPlan = { program, name: form.name, symbol: form.symbol, uri: prep.data.uri, decimals: form.decimals, supplyBaseUnits: BigInt(form.supply), revokeMint: form.revokeMint, revokeFreeze: form.revokeFreeze, immutableMetadata: form.immutableMeta, fee: prep.data.fee.treasury ? { lamports: BigInt(prep.data.fee.lamports), treasury: prep.data.fee.treasury } : null };
  const { rentBytes } = mintAccountSize(plan, mint.publicKey, wallet.publicKey);
  const rent = await conn.getMinimumBalanceForRentExemption(rentBytes);
  const tx = new Transaction().add(...buildCreateTokenInstructions(plan, { wallet: wallet.publicKey, mint: mint.publicKey }, rent));
  const { blockhash } = await conn.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  tx.feePayer = wallet.publicKey;
  tx.sign(wallet, mint);
  console.log("tx bytes", tx.serialize().length);
  const sig = await conn.sendRawTransaction(tx.serialize());
  console.log("sent", sig, "mint", mint.publicKey.toBase58());

  const sub = await fetch(`${base}/api/tokens/creations/${prep.data.creationId}/submit`, { method: "POST", headers: H, body: JSON.stringify({ signature: sig, mint: mint.publicKey.toBase58() }) }).then((r) => r.json());
  console.log("submit →", sub.ok ? sub.data.creation.status : JSON.stringify(sub), sub.data?.creation?.error ?? "");
}
main().catch((e) => { console.error(e); process.exit(1); });
