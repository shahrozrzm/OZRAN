import "server-only";
import { db } from "./db";

/**
 * Re-computes the audit log hash chain in the database (same SQL functions the insert trigger uses) and reports the
 * first break: a row whose stored hash does not match its content, or whose prevHash is not the previous row's hash
 * (a deleted or inserted row), or a gap in seq.
 */
export async function verifyAuditChain(): Promise<{ ok: boolean; rows: number; lastSeq: number | null; firstBreak: number | null; reason: string | null }> {
  const [r] = await db.$queryRaw<{ rows: bigint; last: number | null; brk: number | null; reason: string | null }[]>`
    WITH c AS (
      SELECT seq, hash, "prevHash",
        lag(hash) OVER (ORDER BY seq) AS prev_hash,
        lag(seq) OVER (ORDER BY seq) AS prev_seq,
        audit_log_hash("prevHash", audit_log_canonical(seq, action, category, severity, "targetType", "targetId", "actorRef", meta::jsonb, "createdAt")) AS recomputed
      FROM "AuditLog" WHERE seq IS NOT NULL
    ), b AS (
      SELECT seq, CASE
        WHEN recomputed <> hash THEN 'content changed'
        WHEN "prevHash" IS DISTINCT FROM prev_hash THEN 'link broken'
        WHEN prev_seq IS NOT NULL AND seq <> prev_seq + 1 THEN 'row missing'
        WHEN prev_seq IS NULL AND seq <> 1 THEN 'first rows missing'
      END AS reason FROM c
    )
    SELECT (SELECT count(*) FROM c) AS rows, (SELECT max(seq) FROM c) AS last,
      (SELECT seq FROM b WHERE reason IS NOT NULL ORDER BY seq LIMIT 1) AS brk,
      (SELECT reason FROM b WHERE reason IS NOT NULL ORDER BY seq LIMIT 1) AS reason`;
  return { ok: r.brk == null, rows: Number(r.rows), lastSeq: r.last, firstBreak: r.brk, reason: r.reason };
}
