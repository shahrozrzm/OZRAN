import { ok, route, clientIp } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { databaseUnavailable } from "@/lib/server/db-unavailable";
import { rpc } from "@/lib/server/rpc";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { getPairs, getPrices, getTokensByIds } from "@/lib/market";
import { uploadStore } from "@/lib/server/storage";
import { automationNetworks, executorKeypair } from "@/lib/swig/config";
import { executorBalanceState } from "@/lib/copy-trade/executor-health";

const SOL = "So11111111111111111111111111111111111111112";
type Check = { key: string; state: "operational" | "degraded" | "down"; latencyMs: number | null; detail?: string };

async function probe(key: string, fn: () => Promise<unknown>, ok: (v: unknown) => boolean = () => true, timed = true): Promise<Check> {
  const t0 = performance.now();
  try {
    const v = await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error("Timed out")), 8000))]);
    const ms = Math.round(performance.now() - t0);
    return { key, state: ok(v) ? (ms > 3000 ? "degraded" : "operational") : "degraded", latencyMs: timed ? ms : null, detail: typeof v === "number" ? String(v) : undefined };
  } catch (e) {
    // Database errors quote the failing call; the public answer only says which kind it is.
    const db = databaseUnavailable(e);
    const detail = db === "quota" ? "database allowance used up" : db ? "database unreachable" : /prisma/i.test((e as Error).message) ? "database error" : (e as Error).message.slice(0, 120);
    return { key, state: "down", latencyMs: null, detail };
  }
}

/**
 * Copy-trading executor balance, only for networks where automation is on. The address is already public (users grant
 * it a role); the balance is public on-chain. Detail is the balance in lamports.
 */
async function executorChecks(): Promise<Check[]> {
  const key = executorKeypair();
  const networks = automationNetworks();
  // Switched on but the key does not parse: say so (never the key itself) instead of looking switched off.
  if (!key) return networks.map((network) => ({ key: network === "devnet" ? "copyExecutorDevnet" : "copyExecutorMainnet", state: "down", latencyMs: null, detail: "executor key missing or not a JSON array of 64 numbers" }));
  return Promise.all(networks.map(async (network): Promise<Check> => {
    const name = network === "devnet" ? "copyExecutorDevnet" : "copyExecutorMainnet";
    try {
      const { value } = await rpc<{ value: number }>(network, "getBalance", [key.publicKey.toBase58(), { commitment: "confirmed" }]);
      return { key: name, state: executorBalanceState(value), latencyMs: null, detail: String(value) };
    } catch (e) {
      return { key: name, state: "degraded", latencyMs: null, detail: `balance unknown: ${(e as Error).message.slice(0, 80)}` };
    }
  }));
}

/** Live dependency checks. Results are shared for 20s so the page cannot be used to hammer providers. */
export const GET = route(async (req) => {
  await enforceRateLimit(`status:${clientIp(req)}`, 30, 60_000);
  const checks = await cached("status:checks", 20_000, () => Promise.all([
    probe("database", () => db.$queryRaw`select 1`),
    // Reads a name that never exists: a reachable store answers "not found"; auth or network errors mark it down.
    probe("storage", () => uploadStore().get("00000000000000000000000000000000.png"), (v) => v === null),
    probe("rpcDevnet", () => rpc<number>("devnet", "getSlot"), (v) => typeof v === "number"),
    probe("rpcMainnet", () => rpc<number>("mainnet", "getSlot"), (v) => typeof v === "number"),
    // Provider probes may hit OZRAN's short cache, so their latency is not meaningful and is not shown.
    probe("jupiter", () => getPrices([SOL]), (v) => !!(v as Record<string, unknown>)[SOL], false),
    probe("dexscreener", () => getPairs(SOL), (v) => ((v as { pairs: unknown[] }).pairs?.length ?? 0) > 0, false),
    probe("coingecko", () => getTokensByIds(["cg:bitcoin"]), (v) => (v as unknown[]).length > 0, false),
  ]).then(async (base) => [...base, ...(await executorChecks())]));
  return ok({ checks, checkedAt: new Date().toISOString() });
});
