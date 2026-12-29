/**
 * Lifecycle of a bonding-curve launch as the app shows it. The chain decides trading / graduated / migrated; the
 * extra states only describe the app's attempts at the permissionless `migrate` instruction. Pure and unit-tested.
 */
import type { CurveStatus } from "./curve";

export type CurvePhase = "ACTIVE" | "THRESHOLD_REACHED" | "MIGRATION_PENDING" | "MIGRATED" | "MIGRATION_FAILED" | "MANUAL_INTERVENTION";
export const CURVE_PHASES: CurvePhase[] = ["ACTIVE", "THRESHOLD_REACHED", "MIGRATION_PENDING", "MIGRATED", "MIGRATION_FAILED", "MANUAL_INTERVENTION"];

/** After this many failed automatic attempts the curve waits for a person (anyone can still press "Complete migration"). */
export const MAX_AUTO_MIGRATION_ATTEMPTS = 6;

/** The phase for a chain status, keeping migration bookkeeping while the curve is still waiting to migrate. */
export function phaseFor(chain: CurveStatus, current: CurvePhase | null): CurvePhase {
  if (chain === "migrated") return "MIGRATED";
  if (chain === "trading") return "ACTIVE";
  return current === "MIGRATION_PENDING" || current === "MIGRATION_FAILED" || current === "MANUAL_INTERVENTION" ? current : "THRESHOLD_REACHED";
}

/** Minutes to wait before automatic attempt `attempts + 1`: 1, 2, 4, 8, 16, 32, capped at 60. */
export const migrationBackoffMinutes = (attempts: number) => Math.min(60, 2 ** Math.max(0, attempts));

/** Phase after a failed attempt. */
export const phaseAfterFailure = (attempts: number): CurvePhase => (attempts >= MAX_AUTO_MIGRATION_ATTEMPTS ? "MANUAL_INTERVENTION" : "MIGRATION_FAILED");

/** Whether the cron should try now. */
export function migrationDue(row: { phase: CurvePhase; migrationAttempts: number; nextMigrationAt: Date | null }, now: Date) {
  if (row.phase !== "THRESHOLD_REACHED" && row.phase !== "MIGRATION_PENDING" && row.phase !== "MIGRATION_FAILED") return false;
  if (row.migrationAttempts >= MAX_AUTO_MIGRATION_ATTEMPTS) return false;
  return !row.nextMigrationAt || row.nextMigrationAt <= now;
}
