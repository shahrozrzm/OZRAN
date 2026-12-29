/**
 * Downloads the real mainnet program binaries (and the Squads ProgramConfig account) used by the
 * LiteSVM integration tests into .cache/, plus Raydium CPMM's devnet program and AMM config (used by the copy-trading
 * automation test, since devnet automation routes through CPMM) and the deployed OZRAN trading vault. Read-only RPC
 * calls; no keys involved.
 * Usage: npx tsx scripts/fetch-programs.ts [mainnetRpcUrl] [devnetRpcUrl]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const RPC = process.argv[2] ?? process.env.SOLANA_RPC_MAINNET ?? "https://api.mainnet-beta.solana.com";
const OUT = path.resolve(import.meta.dirname, "../.cache");
const PROGRAMS = { "mpl_token_metadata.so": "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s", "squads_v4.so": "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf", "swig.so": "swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB" };
const SQUADS_PROGRAM_CONFIG = "BSTq9w3kZwNwpBXJEvTZz2G9ZTNyKBvoSeXMvwb4cNZr";
const DEVNET_RPC = process.argv[3] ?? process.env.SOLANA_RPC_DEVNET ?? "https://api.devnet.solana.com";
const CPMM_DEVNET = "DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb";
const CPMM_DEVNET_CONFIG_0 = "5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy";
const CPMM_DEVNET_FEE = "3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy"; // receives the pool-creation fee
/** OZRAN trading vault as deployed on devnet (Phase 5b): the tests run the exact deployed binary. */
const TRADING_VAULT_DEVNET = "5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg";
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

async function account(address: string, rpc = RPC) {
  const r = await fetch(rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [address, { encoding: "base64" }] }) });
  const j = await r.json();
  if (!j.result?.value) throw new Error(`account ${address} not found`);
  return { ...j.result.value, bytes: Buffer.from(j.result.value.data[0], "base64") } as { owner: string; lamports: number; bytes: Buffer };
}
function b58(bytes: Uint8Array) {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex")), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b) break; s = "1" + s; }
  return s;
}

async function main() {
mkdirSync(OUT, { recursive: true });
for (const [file, id] of Object.entries(PROGRAMS)) {
  // Upgradeable loader: program account holds [u32 tag=2][programdata pubkey]; programdata holds a 45-byte header then the ELF.
  const prog = await account(id);
  const data = await account(b58(prog.bytes.subarray(4, 36)));
  writeFileSync(path.join(OUT, file), data.bytes.subarray(45));
  console.log(`${file}: ${data.bytes.length - 45} bytes`);
}
const cfg = await account(SQUADS_PROGRAM_CONFIG);
writeFileSync(path.join(OUT, "squads_program_config.json"), JSON.stringify({ address: SQUADS_PROGRAM_CONFIG, owner: cfg.owner, lamports: cfg.lamports, data: cfg.bytes.toString("base64") }));
console.log("squads_program_config.json written");
const cp = await account(CPMM_DEVNET, DEVNET_RPC);
const cpData = await account(b58(cp.bytes.subarray(4, 36)), DEVNET_RPC);
writeFileSync(path.join(OUT, "cpmm_devnet.so"), cpData.bytes.subarray(45));
const cc = await account(CPMM_DEVNET_CONFIG_0, DEVNET_RPC);
const fee = await account(CPMM_DEVNET_FEE, DEVNET_RPC);
writeFileSync(path.join(OUT, "cpmm_devnet_config.json"), JSON.stringify([
  { address: CPMM_DEVNET_CONFIG_0, owner: cc.owner, lamports: cc.lamports, data: cc.bytes.toString("base64") },
  { address: CPMM_DEVNET_FEE, owner: fee.owner, lamports: fee.lamports, data: fee.bytes.toString("base64") },
]));
console.log(`cpmm_devnet.so: ${cpData.bytes.length - 45} bytes; cpmm_devnet_config.json written`);
const tv = await account(TRADING_VAULT_DEVNET, DEVNET_RPC);
const tvData = await account(b58(tv.bytes.subarray(4, 36)), DEVNET_RPC);
writeFileSync(path.join(OUT, "trading_vault_devnet.so"), tvData.bytes.subarray(45));
console.log(`trading_vault_devnet.so: ${tvData.bytes.length - 45} bytes`);
}
main().catch((e) => { console.error(e); process.exit(1); });
