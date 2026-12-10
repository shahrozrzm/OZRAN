/**
 * Helius webhook payload → the wallet addresses it mentions (stage A2, docs/COPY_BOT_UPGRADE_PLAN.md).
 * The payload is only a hint about WHICH followed wallets to look at now. Nothing else in it is used: the executor
 * re-reads the leader's transactions from RPC exactly as the one-minute cron does, so a forged or altered payload can
 * at most make the executor look at a wallet early.
 * Accepts both Helius formats: "enhanced" (feePayer, accountData, transfers) and "raw" (transaction.message.accountKeys).
 */
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_TXS = 100;
const MAX_KEYS_PER_TX = 64;
const MAX_ADDRESSES = 2_000;

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function hookAddresses(body: unknown): string[] {
  const out = new Set<string>();
  const add = (v: unknown) => { if (out.size < MAX_ADDRESSES && typeof v === "string" && BASE58.test(v)) out.add(v); };
  for (const item of arr(body).slice(0, MAX_TXS)) {
    const t = rec(item);
    add(t.feePayer);
    for (const a of arr(t.accountData).slice(0, MAX_KEYS_PER_TX)) add(rec(a).account);
    for (const x of [...arr(t.nativeTransfers), ...arr(t.tokenTransfers)].slice(0, MAX_KEYS_PER_TX)) { add(rec(x).fromUserAccount); add(rec(x).toUserAccount); }
    for (const k of arr(rec(rec(t.transaction).message).accountKeys).slice(0, MAX_KEYS_PER_TX)) add(typeof k === "string" ? k : rec(k).pubkey);
  }
  return [...out];
}
