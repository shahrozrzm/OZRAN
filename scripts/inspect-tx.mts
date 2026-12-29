/**
 * Read-only: prints what a confirmed transaction did, for docs/EVIDENCE.md. Sends nothing, signs nothing.
 *   npx tsx scripts/inspect-tx.mts <signature> [mainnet|devnet]
 */
const [sig, net = "mainnet"] = process.argv.slice(2);
if (!sig) throw new Error("usage: npx tsx scripts/inspect-tx.mts <signature> [mainnet|devnet]");
const TREASURY = "Er6D2qSJnEwhyB93H8643j3Qd1Ayu3id8sQZcGyA4n4o";
const NAMES: Record<string, string> = {
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: "Jupiter Swap", j1o2qRpjcyUwEvwtcfhEQefh773ZgjxcVRry7LDqg5X: "Jupiter Trigger (limit)",
  DCA265Vj8a9CEuX1eb1LWRnDT7uK6q1xMipnNyatn23M: "Jupiter Recurring (DCA)", "11111111111111111111111111111111": "System",
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: "SPL Token", TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: "Token-2022",
  ComputeBudget111111111111111111111111111111: "Compute Budget", ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: "Associated Token",
  metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s: "Metaplex Metadata", "9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3": "OZRAN Launchpad",
};
const url = net === "devnet" ? "https://api.devnet.solana.com" : "https://api.mainnet-beta.solana.com";
const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }] }) }).then((x) => x.json());
const tx = r.result;
if (!tx) { console.log("not found", r.error?.message ?? ""); process.exit(1); }
const keys: { pubkey: string; signer: boolean }[] = tx.transaction.message.accountKeys;
const t = keys.findIndex((k) => k.pubkey === TREASURY);
console.log({
  network: net, signature: sig, slot: tx.slot, time: tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null,
  status: tx.meta.err ? `FAILED ${JSON.stringify(tx.meta.err)}` : "success",
  feePayer: keys[0].pubkey, networkFeeLamports: tx.meta.fee,
  programs: [...new Set(tx.transaction.message.instructions.map((i: { programId: string }) => NAMES[i.programId] ?? i.programId))],
  ozranTreasuryReceivedLamports: t >= 0 ? tx.meta.postBalances[t] - tx.meta.preBalances[t] : 0,
});
