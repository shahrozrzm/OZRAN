-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "actorRef" TEXT,
ADD COLUMN     "hash" TEXT,
ADD COLUMN     "prevHash" TEXT,
ADD COLUMN     "seq" INTEGER;

-- CreateTable
CREATE TABLE "OpsAlert" (
    "id" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "reference" TEXT,
    "count" INTEGER NOT NULL DEFAULT 1,
    "firstSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'open',
    "acknowledgedById" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),

    CONSTRAINT "OpsAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OpsAlert_fingerprint_key" ON "OpsAlert"("fingerprint");

-- CreateIndex
CREATE INDEX "OpsAlert_status_lastSeen_idx" ON "OpsAlert"("status", "lastSeen");

-- CreateIndex
CREATE INDEX "OpsAlert_category_lastSeen_idx" ON "OpsAlert"("category", "lastSeen");

-- CreateIndex
CREATE UNIQUE INDEX "AuditLog_seq_key" ON "AuditLog"("seq");


-- ---------------------------------------------------------------------------------------------------------------
-- Tamper-evident, append-only audit log.
-- Every row gets seq = previous + 1, prevHash = previous row's hash, and
--   hash = sha256(prevHash || '|' || canonical row)
-- computed here in the database (so no application path can skip it). Rows are serialised with an advisory lock.
-- UPDATE is refused except the two privacy updates the app makes: actorId -> NULL (user deleted, the actor stays in
-- actorRef, which is hashed) and ipAddress -> NULL. DELETE and TRUNCATE are refused.
-- ---------------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION audit_log_canonical(seq INTEGER, action TEXT, category TEXT, severity TEXT, target_type TEXT,
  target_id TEXT, actor_ref TEXT, meta JSONB, created_at TIMESTAMP(3)) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT concat_ws('|', seq::text, action, category, severity, coalesce(target_type, ''), coalesce(target_id, ''),
    coalesce(actor_ref, ''), coalesce(meta::text, ''), to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS'))
$$;

CREATE OR REPLACE FUNCTION audit_log_hash(prev TEXT, canonical TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(coalesce(prev, 'GENESIS') || '|' || canonical, 'UTF8')), 'hex')
$$;

CREATE OR REPLACE FUNCTION audit_log_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE last_seq INTEGER; last_hash TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(727274);
  SELECT a.seq, a.hash INTO last_seq, last_hash FROM "AuditLog" a WHERE a.seq IS NOT NULL ORDER BY a.seq DESC LIMIT 1;
  NEW.seq := coalesce(last_seq, 0) + 1;
  NEW."prevHash" := last_hash;
  NEW."actorRef" := coalesce(NEW."actorRef", NEW."actorId");
  NEW.hash := audit_log_hash(last_hash, audit_log_canonical(NEW.seq, NEW.action, NEW.category, NEW.severity,
    NEW."targetType", NEW."targetId", NEW."actorRef", NEW.meta::jsonb, NEW."createdAt"));
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION audit_log_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'AuditLog is append-only (%)', TG_OP USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (NEW.id, NEW.action, NEW.category, NEW.severity, NEW."targetType", NEW."targetId", NEW.meta::text, NEW."createdAt",
      NEW."actorRef", NEW.seq, NEW."prevHash", NEW.hash)
     IS DISTINCT FROM (OLD.id, OLD.action, OLD.category, OLD.severity, OLD."targetType", OLD."targetId", OLD.meta::text,
      OLD."createdAt", OLD."actorRef", OLD.seq, OLD."prevHash", OLD.hash)
     OR (NEW."actorId" IS NOT NULL AND NEW."actorId" IS DISTINCT FROM OLD."actorId")
     OR (NEW."ipAddress" IS NOT NULL AND NEW."ipAddress" IS DISTINCT FROM OLD."ipAddress") THEN
    RAISE EXCEPTION 'AuditLog is append-only (only actorId/ipAddress may be cleared)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

-- Chain the rows that already exist, oldest first.
DO $$
DECLARE r RECORD; prev TEXT := NULL; n INTEGER := 0;
BEGIN
  FOR r IN SELECT * FROM "AuditLog" ORDER BY "createdAt", id LOOP
    n := n + 1;
    UPDATE "AuditLog" SET seq = n, "prevHash" = prev, "actorRef" = coalesce("actorRef", "actorId"),
      hash = audit_log_hash(prev, audit_log_canonical(n, r.action, r.category, r.severity, r."targetType", r."targetId",
        coalesce(r."actorRef", r."actorId"), r.meta::jsonb, r."createdAt"))
    WHERE id = r.id RETURNING hash INTO prev;
  END LOOP;
END $$;

CREATE TRIGGER audit_log_chain BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION audit_log_chain();
CREATE TRIGGER audit_log_guard_row BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION audit_log_guard();
CREATE TRIGGER audit_log_guard_truncate BEFORE TRUNCATE ON "AuditLog" FOR EACH STATEMENT EXECUTE FUNCTION audit_log_guard();
