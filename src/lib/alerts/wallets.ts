import "server-only";
import { db } from "@/lib/server/db";
import { SERVED } from "@/lib/server/served";
import { notify } from "@/lib/server/notify";
import { rpc } from "@/lib/server/rpc";

const MAX_WALLETS_PER_RUN = 200;
const LOOKBACK = 10;

/**
 * Watched-wallet activity (Mainnet): notifies when a wallet the user watches with "notify" on has new transactions.
 * The first check only records where the wallet is, so nobody is alerted about old history. Each new signature is
 * saved with a conditional update, so overlapping runs cannot notify twice.
 */
export async function checkWalletActivity() {
  const wallets = await db.watchedWallet.findMany({
    where: { notify: true, user: { status: { in: SERVED } } },
    orderBy: [{ lastCheckedAt: { sort: "asc", nulls: "first" } }],
    take: MAX_WALLETS_PER_RUN,
  });
  let fired = 0;
  const queue = [...wallets];
  // People often watch the same wallet: ask the RPC once per address, not once per person.
  const seen = new Map<string, Promise<{ signature: string; err: unknown }[]>>();
  const recent = (address: string) => {
    let p = seen.get(address);
    if (!p) seen.set(address, (p = rpc<{ signature: string; err: unknown }[]>("mainnet", "getSignaturesForAddress", [address, { limit: LOOKBACK }])));
    return p;
  };
  const worker = async () => {
    for (let w = queue.shift(); w; w = queue.shift()) {
      try {
        const sigs = await recent(w.address);
        const newest = sigs[0]?.signature ?? null;
        if (!newest || newest === w.lastSignature) {
          await db.watchedWallet.update({ where: { id: w.id }, data: { lastCheckedAt: new Date() } });
          continue;
        }
        const r = await db.watchedWallet.updateMany({ where: { id: w.id, lastSignature: w.lastSignature }, data: { lastSignature: newest, lastCheckedAt: new Date() } });
        if (!r.count || !w.lastSignature) continue; // raced, or first look (baseline only)
        const idx = sigs.findIndex((s) => s.signature === w.lastSignature);
        const count = idx < 0 ? `${LOOKBACK}+` : String(idx);
        fired++;
        await notify(w.userId, "WALLET_ACTIVITY", {
          title: "notifications.walletActivity.title",
          body: "notifications.walletActivity.body",
          data: { label: w.label, count, address: w.address },
          href: `/app/scanner/wallet?address=${w.address}`,
        });
      } catch (e) {
        console.error("[alerts] wallet check failed", (e as Error).message);
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return { checked: wallets.length, fired };
}
