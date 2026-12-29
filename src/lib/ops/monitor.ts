import "server-only";
import { verifyAuditChain } from "@/lib/server/audit-chain";
import { scrub } from "@/lib/errors/scrub";
import { db } from "@/lib/server/db";
import { rpc } from "@/lib/server/rpc";
import { serverEnv } from "@/lib/env";
import { publicEnv } from "@/lib/env";
import { LAUNCHPAD_PROGRAM_ID } from "@/lib/launchpad/program";
import { VAULT_DEPLOYMENTS } from "@/lib/vault/program";
import type { NetworkId } from "@/lib/env";
import { clearAlert, raiseAlert, sendOps, type AlertInput } from "./alerts";
import { emergencyState, SWITCHES } from "./emergency";

/**
 * Monitor run (at least every 30 minutes, see db-wake.ts, from the Worker's scheduled job). Each check either raises its alert or clears it.
 * Read-only: it never sends a transaction or changes anything but the alert table and its own snapshot.
 *
 * Checks: database, RPC (both networks), copy-automation lease, copy-trade failures, error spikes, fee-treasury
 * balance drops, program upgrades / upgrade-authority changes, emergency switches left on.
 */
const SNAPSHOT_KEY = "monitor.snapshot";
type Snapshot = { treasury?: { address: string; lamports: string; at: string }; programs?: Record<string, { authority: string | null; slot: number }> };
export type CheckResult = { check: string; ok: boolean; alert?: AlertInput };

/** Pure: treasury drop rule. A fall of ≥ 20% (and ≥ 0.5 SOL) since the last run is a warning; ≥ 50% is critical. */
export function treasuryDrop(prev: bigint, now: bigint): { severity: "warning" | "critical"; pct: number } | null {
  if (prev <= 0n || now >= prev) return null;
  const drop = prev - now;
  if (drop < 500_000_000n) return null;
  const pct = Number((drop * 10_000n) / prev) / 100;
  if (pct >= 50) return { severity: "critical", pct };
  if (pct >= 20) return { severity: "warning", pct };
  return null;
}

/** Pure: program change rule. Any change of upgrade authority or deploy slot is critical (it must be a planned upgrade). */
export function programChange(prev: { authority: string | null; slot: number } | undefined, now: { authority: string | null; slot: number }) {
  if (!prev) return null;
  if (prev.authority !== now.authority) return `upgrade authority changed: ${prev.authority ?? "none"} -> ${now.authority ?? "none (immutable)"}`;
  if (prev.slot !== now.slot) return `program redeployed at slot ${now.slot} (was ${prev.slot})`;
  return null;
}

export async function programInfo(network: NetworkId, program: string) {
  const acc = await rpc<{ value: { data: { parsed?: { info?: { programData?: string } } } } | null }>(network, "getAccountInfo", [program, { encoding: "jsonParsed" }]);
  const pd = acc.value?.data.parsed?.info?.programData;
  if (!pd) return null;
  const d = await rpc<{ value: { data: { parsed?: { info?: { authority?: string | null; slot?: number } } } } | null }>(network, "getAccountInfo", [pd, { encoding: "jsonParsed", dataSlice: { offset: 0, length: 0 } }]);
  const info = d.value?.data.parsed?.info;
  return info ? { authority: info.authority ?? null, slot: Number(info.slot ?? 0) } : null;
}

export async function runMonitor(now = new Date()): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const done = async (r: CheckResult) => {
    results.push(r);
    try { if (r.alert) await raiseAlert(r.alert); else await clearAlert(`check:${r.check}`); } catch (e) { console.error("[monitor]", r.check, (e as Error).message); }
  };

  // 1. Database. If it is down nothing can be stored, so the alert goes straight to the channels.
  try {
    const t0 = Date.now();
    await db.$queryRaw`SELECT 1`;
    const ms = Date.now() - t0;
    await done(ms > 3_000
      ? { check: "database", ok: false, alert: { fingerprint: "check:database", severity: "warning", category: "database", title: `Database slow: ${ms} ms for SELECT 1` } }
      : { check: "database", ok: true });
  } catch (e) {
    results.push({ check: "database", ok: false });
    await sendOps(`🔴 OZRAN CRITICAL · database\nDatabase unreachable: ${scrub((e as Error).message.replace(/postgres(ql)?:\/\/\S+/gi, "[url]"), 200)}\nat: ${now.toISOString()}`).catch(() => false);
    return results; // the other checks need the database
  }

  // 2. RPC, per network.
  const networks: NetworkId[] = publicEnv.mainnetEnabled ? ["devnet", "mainnet"] : ["devnet"];
  for (const n of networks) {
    try {
      const t0 = Date.now();
      await rpc<number>(n, "getSlot", [{ commitment: "confirmed" }]);
      const ms = Date.now() - t0;
      await done(ms > 5_000 ? { check: `rpc-${n}`, ok: false, alert: { fingerprint: `check:rpc-${n}`, severity: "warning", category: "rpc", title: `Solana ${n} RPC slow: ${ms} ms` } } : { check: `rpc-${n}`, ok: true });
    } catch (e) {
      await done({ check: `rpc-${n}`, ok: false, alert: { fingerprint: `check:rpc-${n}`, severity: n === "mainnet" ? "critical" : "warning", category: "rpc", title: `Solana ${n} RPC unavailable`, detail: (e as Error).message } });
    }
  }

  // 3. Copy-trade executions failing (last hour).
  const hourAgo = new Date(now.getTime() - 3600_000);
  const failed = await db.copyExecution.count({ where: { status: "FAILED", updatedAt: { gte: hourAgo } } });
  await done(failed >= 3
    ? { check: "copy-failures", ok: false, alert: { fingerprint: "check:copy-failures", severity: failed >= 10 ? "critical" : "warning", category: "copy", title: `${failed} copy-trade executions failed in the last hour` } }
    : { check: "copy-failures", ok: true });

  // 4. Copy-automation lease stuck (a run that never released its lease long after expiry).
  const stale = await db.jobLease.findMany({ where: { name: { startsWith: "copy-automation:" }, expiresAt: { lt: new Date(now.getTime() - 15 * 60_000) } } });
  await done(stale.length
    ? { check: "job-lease", ok: false, alert: { fingerprint: "check:job-lease", severity: "warning", category: "job", title: `Job lease stale: ${stale.map((s) => s.name).join(", ")}` } }
    : { check: "job-lease", ok: true });

  // 5. Error spike: unresolved server errors seen ≥ 20 times, active in the last 35 minutes (the longest gap between runs).
  const spikes = await db.errorEvent.findMany({ where: { resolvedAt: null, source: "server", count: { gte: 20 }, lastSeen: { gte: new Date(now.getTime() - 35 * 60_000) } }, take: 3, orderBy: { count: "desc" } });
  await done(spikes.length
    ? { check: "errors", ok: false, alert: { fingerprint: "check:errors", severity: "warning", category: "errors", title: `${spikes.length} recurring server error(s)`, detail: spikes.map((s) => `${s.count}× ${s.message}`).join("\n") } }
    : { check: "errors", ok: true });

  // 6 + 7 need a snapshot of the previous run.
  const snapRow = await db.systemSetting.findUnique({ where: { key: SNAPSHOT_KEY } });
  const prev = (snapRow?.value ?? {}) as Snapshot;
  const next: Snapshot = { ...prev };

  // 6. Fee treasury balance (mainnet only; the treasury is the address the platform fees are paid to).
  const treasury = serverEnv().feeTreasury;
  if (treasury && publicEnv.mainnetEnabled) {
    try {
      const bal = BigInt((await rpc<{ value: number }>("mainnet", "getBalance", [treasury, { commitment: "confirmed" }])).value);
      const p = prev.treasury?.address === treasury ? BigInt(prev.treasury.lamports) : null;
      const drop = p != null ? treasuryDrop(p, bal) : null;
      await done(drop
        ? { check: "treasury", ok: false, alert: { fingerprint: "check:treasury", severity: drop.severity, category: "treasury", title: `Fee treasury balance fell ${drop.pct}% since the last check`, detail: `${Number(p) / 1e9} SOL -> ${Number(bal) / 1e9} SOL`, reference: treasury } }
        : { check: "treasury", ok: true });
      next.treasury = { address: treasury, lamports: bal.toString(), at: now.toISOString() };
    } catch { results.push({ check: "treasury", ok: false }); }
  }

  // 7. Programs: upgrade authority and deploy slot.
  const programs: [NetworkId, string, string][] = [["devnet", "launchpad", LAUNCHPAD_PROGRAM_ID]];
  for (const [n, d] of Object.entries(VAULT_DEPLOYMENTS)) if (d) programs.push([n as NetworkId, "vault", d.programId.toBase58()]);
  next.programs = { ...(prev.programs ?? {}) };
  for (const [n, name, id] of programs) {
    if (n === "mainnet" && !publicEnv.mainnetEnabled) continue;
    const key = `${n}:${id}`;
    try {
      const info = await programInfo(n, id);
      if (!info) continue;
      const change = programChange(prev.programs?.[key], info);
      // A change raises an alert that stays until an admin resolves it (planned upgrades are acknowledged there).
      if (change) await raiseAlert({ fingerprint: `program:${key}:${info.slot}:${info.authority}`, severity: "critical", category: "program", title: `${name} program on ${n}: ${change}`, reference: id });
      results.push({ check: `program-${name}-${n}`, ok: !change });
      next.programs[key] = info;
    } catch { results.push({ check: `program-${name}-${n}`, ok: false }); }
  }
  await db.systemSetting.upsert({ where: { key: SNAPSHOT_KEY }, create: { key: SNAPSHOT_KEY, value: next }, update: { value: next } });

  // 8. Emergency switches left on: informational reminder (no notification, visible in the alert list).
  const em = await emergencyState(true);
  const on = SWITCHES.filter((s) => em[s].paused);
  await done(on.length
    ? { check: "emergency", ok: false, alert: { fingerprint: "check:emergency", severity: "info", category: "emergency", title: `Emergency switches on: ${on.join(", ")}` } }
    : { check: "emergency", ok: true });

  // 9. Audit log hash chain, once an hour (the first run after the full hour).
  if (now.getUTCMinutes() < 5) {
    try {
      const v = await verifyAuditChain();
      await done(v.ok
        ? { check: "audit-chain", ok: true }
        : { check: "audit-chain", ok: false, alert: { fingerprint: "check:audit-chain", severity: "critical", category: "security", title: `Audit log hash chain broken at entry #${v.firstBreak}`, detail: v.reason ?? undefined } });
    } catch { results.push({ check: "audit-chain", ok: false }); }
  }

  return results;
}
