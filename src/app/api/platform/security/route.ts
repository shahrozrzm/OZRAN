import { ok, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { publicEnv } from "@/lib/env";
import { openMainnetServices } from "@/lib/mainnet-services";
import { programInfo } from "@/lib/ops/monitor";
import { verifyAuditChain } from "@/lib/server/audit-chain";
import { emergencyState, SWITCHES } from "@/lib/ops/emergency";
import { LAUNCHPAD_PROGRAM_ID } from "@/lib/launchpad/program";
import { VAULT_DEPLOYMENTS } from "@/lib/vault/program";

const PROGRAMS = [
  { key: "launchpad", id: LAUNCHPAD_PROGRAM_ID, network: "devnet" as const },
  ...(VAULT_DEPLOYMENTS.devnet ? [{ key: "tradingVault", id: VAULT_DEPLOYMENTS.devnet.programId.toBase58(), network: "devnet" as const }] : []),
];

/**
 * Public Security Center facts, each read live (and shared for a few minutes so the page cannot load the RPC or the
 * database): program upgrade authorities from the chain, the audit-log hash chain check, emergency switches, and
 * the Mainnet switch. `externalAudit` is a fixed false until an independent audit report exists; it is never inferred.
 */
export const GET = route(async (req) => {
  await enforceRateLimit(`security:${clientIp(req)}`, 30, 60_000);
  const [programs, auditChain, emergency] = await Promise.all([
    cached("security:programs", 300_000, () => Promise.all(PROGRAMS.map(async (p) => {
      try {
        const info = await programInfo(p.network, p.id);
        return { ...p, checked: true, executable: !!info, upgradeAuthority: info?.authority ?? null, lastDeploySlot: info?.slot ?? null };
      } catch {
        return { ...p, checked: false, executable: null, upgradeAuthority: null, lastDeploySlot: null };
      }
    }))),
    cached("security:audit-chain", 600_000, async () => {
      try {
        const r = await verifyAuditChain();
        return { checked: true, ok: r.ok, rows: r.rows, lastSeq: r.lastSeq, firstBreak: r.firstBreak };
      } catch {
        return { checked: false, ok: null, rows: null, lastSeq: null, firstBreak: null };
      }
    }),
    emergencyState().then((s) => Object.fromEntries(SWITCHES.map((k) => [k, s[k].paused]))),
  ]);
  return ok({ programs, auditChain, emergency, mainnetEnabled: publicEnv.mainnetEnabled, mainnetServices: openMainnetServices(), externalAudit: false, checkedAt: new Date().toISOString() });
});
