import "server-only";
/**
 * Migration cranker. `migrate` is permissionless: whoever sends it only pays the transaction fee (the pool-creation
 * cost comes out of the curve's own migration reserve). So the app can do it from the cron with a small, low-value
 * key (CURVE_CRANK_KEY, optional), and anyone can do it from the curve page with their own wallet.
 *
 * Every attempt is recorded in CurveMigration (public history). Failures back off (1, 2, 4 … 60 minutes); after
 * MAX_AUTO_MIGRATION_ATTEMPTS the curve is marked MANUAL_INTERVENTION and an ops alert is raised. Mainnet runs only
 * when the launchpad Mainnet gate is on.
 */
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { db } from "./db";
import { rpc } from "./rpc";
import { ingestSignature, readCurve, upsertCurve } from "./curves";
import { raiseAlert } from "@/lib/ops/alerts";
import { buildMigrate, canonicalPool, migrationPoolSigner } from "@/lib/launchpad/curve";
import { LAUNCHPAD_MAINNET_ENABLED } from "@/lib/launchpad/program";
import { MAX_AUTO_MIGRATION_ATTEMPTS, migrationBackoffMinutes, migrationDue, phaseAfterFailure, type CurvePhase } from "@/lib/launchpad/curve-phase";
import type { NetworkId } from "@/lib/env";

let cachedKey: { raw: string; key: Keypair | null } | null = null;
/** The crank key, or null when not configured or malformed. Never logged or returned. It never holds user funds. */
export function crankKeypair(env: Record<string, string | undefined> = process.env): Keypair | null {
  const raw = env.CURVE_CRANK_KEY ?? "";
  if (cachedKey?.raw === raw) return cachedKey.key;
  let key: Keypair | null = null;
  const text = raw.trim().replace(/^["']|["']$/g, "").trim();
  try {
    const bytes = (text.startsWith("[") ? JSON.parse(text) : Array.from(bs58.decode(text))) as unknown;
    if (Array.isArray(bytes) && bytes.length === 64 && bytes.every((b) => Number.isInteger(b) && b >= 0 && b < 256)) key = Keypair.fromSecretKey(Uint8Array.from(bytes));
  } catch { key = null; }
  cachedKey = { raw, key };
  return key;
}

export const crankAllowed = (network: NetworkId) => network === "devnet" || LAUNCHPAD_MAINNET_ENABLED;

async function sendMigrate(network: NetworkId, key: Keypair, curve: { address: string; mint: string; creator: string; cpmmProgram: PublicKey; ammConfig: PublicKey }) {
  const { value } = await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>(network, "getLatestBlockhash", [{ commitment: "confirmed" }]);
  const c = { address: new PublicKey(curve.address), mint: new PublicKey(curve.mint), creator: new PublicKey(curve.creator), cpmmProgram: curve.cpmmProgram, ammConfig: curve.ammConfig };
  // Someone may have opened a pool at the canonical address first: then the pool goes at a fresh address that signs.
  const taken = await rpc<{ value: unknown | null }>(network, "getAccountInfo", [canonicalPool(c).toBase58(), { encoding: "base64", dataSlice: { offset: 0, length: 0 }, commitment: "confirmed" }]);
  const pool = migrationPoolSigner(taken.value != null);
  const tx = new Transaction({ feePayer: key.publicKey, blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight }).add(
    ...buildMigrate({ payer: key.publicKey, curve: c, pool: pool?.publicKey }),
  );
  tx.sign(key, ...(pool ? [pool] : []));
  const b64 = tx.serialize().toString("base64");
  const sim = await rpc<{ value: { err: unknown; logs: string[] | null } }>(network, "simulateTransaction", [b64, { encoding: "base64", commitment: "confirmed" }]);
  if (sim.value.err) throw new Error(`simulation failed: ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).slice(-3).join(" | ")}`.slice(0, 480));
  const signature = await rpc<string>(network, "sendTransaction", [b64, { encoding: "base64", skipPreflight: true, maxRetries: 3 }]);
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const st = await rpc<{ value: ({ err: unknown; confirmationStatus: string } | null)[] }>(network, "getSignatureStatuses", [[signature]]);
    const v = st.value[0];
    if (v?.err) throw new Error(`transaction failed: ${JSON.stringify(v.err)}`.slice(0, 480));
    if (v && (v.confirmationStatus === "confirmed" || v.confirmationStatus === "finalized")) return signature;
  }
  throw new Error(`not confirmed in time: ${signature}`);
}

export type MigrationRun = { curve: string; result: "migrated" | "failed" | "waiting" | "skipped"; detail?: string };

/** One pass over graduated curves of a network. */
export async function runMigrations(network: NetworkId, now = new Date()): Promise<MigrationRun[]> {
  const rows = await db.bondingCurve.findMany({
    where: { network, phase: { in: ["THRESHOLD_REACHED", "MIGRATION_PENDING", "MIGRATION_FAILED"] } },
    orderBy: { graduatedAt: "asc" },
    take: 5,
  });
  const key = crankKeypair();
  const out: MigrationRun[] = [];
  for (const row of rows) {
    // Re-read the chain first: someone may have migrated it already.
    const chain = await readCurve(network, row.address).catch(() => null);
    if (!chain) { out.push({ curve: row.address, result: "skipped", detail: "account not readable" }); continue; }
    if (chain.status !== "graduated") { await upsertCurve(network, chain); out.push({ curve: row.address, result: "skipped", detail: chain.status }); continue; }
    if (!key || !crankAllowed(network)) {
      if (row.phase !== "MIGRATION_PENDING") await db.bondingCurve.update({ where: { id: row.id }, data: { phase: "MIGRATION_PENDING" } });
      out.push({ curve: row.address, result: "waiting", detail: key ? "network not allowed" : "no crank key: anyone can migrate from the curve page" });
      continue;
    }
    if (!migrationDue({ phase: row.phase as CurvePhase, migrationAttempts: row.migrationAttempts, nextMigrationAt: row.nextMigrationAt }, now)) { out.push({ curve: row.address, result: "skipped", detail: "backing off" }); continue; }
    const attempt = row.migrationAttempts + 1;
    const rec = await db.curveMigration.create({ data: { curveId: row.id, attempt, status: "pending", trigger: "cron" } });
    await db.bondingCurve.update({ where: { id: row.id }, data: { phase: "MIGRATION_PENDING", migrationAttempts: attempt } });
    try {
      const signature = await sendMigrate(network, key, { address: row.address, mint: row.mint, creator: row.creator, cpmmProgram: chain.cpmmProgram, ammConfig: chain.ammConfig });
      await db.curveMigration.update({ where: { id: rec.id }, data: { status: "succeeded", signature, finishedAt: new Date() } });
      await ingestSignature(network, signature, { trigger: "cron" });
      const after = await readCurve(network, row.address);
      if (after) await upsertCurve(network, after);
      out.push({ curve: row.address, result: "migrated", detail: signature });
    } catch (e) {
      const msg = (e as Error).message.slice(0, 480);
      const phase = phaseAfterFailure(attempt);
      await db.curveMigration.update({ where: { id: rec.id }, data: { status: "failed", error: msg, finishedAt: new Date() } });
      await db.bondingCurve.update({ where: { id: row.id }, data: { phase, lastMigrationError: msg, nextMigrationAt: new Date(now.getTime() + migrationBackoffMinutes(attempt) * 60_000) } });
      if (phase === "MANUAL_INTERVENTION") {
        await raiseAlert({
          fingerprint: `curve-migration:${network}:${row.address}`, severity: "critical", category: "liquidity",
          title: `Curve migration needs a person (${network})`, detail: `${row.address}: ${MAX_AUTO_MIGRATION_ATTEMPTS} automatic attempts failed. Last error: ${msg}`, reference: row.address,
        }).catch((e: Error) => console.error("[curve-migrator] could not raise the manual-intervention alert", network, row.address, e.message));
      }
      out.push({ curve: row.address, result: "failed", detail: msg });
    }
  }
  return out;
}

/**
 * A user (or admin) migrated from their own wallet and reports the signature. The server checks it on chain; only a
 * real CurveMigrated event of our program changes anything.
 */
export async function recordUserMigration(network: NetworkId, curveAddress: string, signature: string, trigger: "user" | "admin") {
  const events = await ingestSignature(network, signature, { trigger });
  return events.some((e) => e.kind === "CurveMigrated" && e.curve === curveAddress);
}
