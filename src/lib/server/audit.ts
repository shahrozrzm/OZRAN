import "server-only";
import { db } from "./db";
import type { Prisma } from "@/generated/prisma/client";

export type AuditCategory = "auth" | "admin" | "config" | "security" | "tx" | "user";

export async function audit(entry: {
  action: string;
  category: AuditCategory;
  actorId?: string | null;
  severity?: "info" | "warning" | "critical";
  targetType?: string;
  targetId?: string;
  ip?: string;
  meta?: Prisma.InputJsonValue;
}) {
  try {
    await db.auditLog.create({
      data: {
        action: entry.action,
        category: entry.category,
        actorId: entry.actorId ?? null,
        severity: entry.severity ?? "info",
        targetType: entry.targetType,
        targetId: entry.targetId,
        ipAddress: entry.ip,
        meta: entry.meta,
      },
    });
  } catch (err) {
    // Audit must never break the request, but failures are surfaced in logs.
    console.error("[audit] failed to write", entry.action, err);
  }
}
