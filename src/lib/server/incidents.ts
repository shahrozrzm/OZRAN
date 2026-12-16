import "server-only";
import { z } from "zod";
import { db } from "./db";

export const INCIDENT_SEVERITIES = ["minor", "major", "critical"] as const;
export const INCIDENT_STATUSES = ["investigating", "identified", "monitoring", "resolved"] as const;
export const INCIDENT_COMPONENTS = ["web", "api", "database", "rpc", "launchpad", "trading", "token-creator", "vaults", "copy-trading", "notifications"] as const;

const text = (max: number) => z.string().trim().min(3).max(max);

export const createIncidentSchema = z.object({
  title: text(140),
  severity: z.enum(INCIDENT_SEVERITIES),
  status: z.enum(INCIDENT_STATUSES).default("investigating"),
  components: z.array(z.enum(INCIDENT_COMPONENTS)).min(1).max(INCIDENT_COMPONENTS.length),
  startedAt: z.coerce.date().refine((d) => d.getTime() <= Date.now() + 60_000, { message: "Start time cannot be in the future" }).optional(),
  message: text(2000),
});
export const incidentUpdateSchema = z.object({ status: z.enum(INCIDENT_STATUSES), message: text(2000) });

/** Public view: no author ids. Newest first, with each incident's timeline oldest first. */
export async function publicIncidents(limit = 50) {
  const rows = await db.incident.findMany({
    orderBy: { startedAt: "desc" }, take: limit,
    select: { id: true, title: true, severity: true, status: true, components: true, startedAt: true, resolvedAt: true, updates: { orderBy: { createdAt: "asc" }, select: { status: true, message: true, createdAt: true } } },
  });
  return { incidents: rows, open: rows.filter((r) => r.status !== "resolved").length };
}

export async function createIncident(input: z.infer<typeof createIncidentSchema>, actorId: string) {
  const startedAt = input.startedAt ?? new Date();
  return db.incident.create({
    data: {
      title: input.title, severity: input.severity, status: input.status, components: [...new Set(input.components)], startedAt,
      resolvedAt: input.status === "resolved" ? new Date() : null, createdById: actorId,
      updates: { create: { status: input.status, message: input.message, authorId: actorId } },
    },
    include: { updates: true },
  });
}

/** Adds a timeline entry and moves the incident to its status. Resolving stamps resolvedAt; reopening clears it. */
export async function addIncidentUpdate(id: string, input: z.infer<typeof incidentUpdateSchema>, actorId: string) {
  return db.$transaction(async (tx) => {
    const current = await tx.incident.findUnique({ where: { id }, select: { id: true } });
    if (!current) return null;
    await tx.incidentUpdate.create({ data: { incidentId: id, status: input.status, message: input.message, authorId: actorId } });
    return tx.incident.update({
      where: { id }, data: { status: input.status, resolvedAt: input.status === "resolved" ? new Date() : null },
      include: { updates: { orderBy: { createdAt: "asc" } } },
    });
  });
}
