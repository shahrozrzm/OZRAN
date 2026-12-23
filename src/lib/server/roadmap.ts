import "server-only";
import { z } from "zod";
import { db } from "./db";
import { Errors } from "./api-errors";
import { applyChanges, changeProblem, ROADMAP_STATUSES, type ChangeProblem, type RoadmapChange, type RoadmapStatus } from "@/lib/roadmap";
import { cleanSourceUrl } from "@/lib/site-content";

export const roadmapChangeSchema = z.strictObject({
  itemKey: z.string().max(40),
  toStatus: z.enum(ROADMAP_STATUSES),
  note: z.string().trim().min(10).max(500),
  evidenceUrl: z.string().trim().max(300).nullable().default(null).transform((v, ctx) => {
    if (!v) return null;
    const url = cleanSourceUrl(v);
    if (!url) ctx.addIssue({ code: "custom", message: "The evidence must be an https:// address" });
    return url;
  }),
});

const PROBLEMS: Record<ChangeProblem, string> = {
  unknownItem: "No such roadmap item",
  sameStatus: "The item already has this status",
  evidence: "This status needs a public link as evidence",
  audit: "This item cannot be completed before the external security audit is",
};

/** Newest first, without the author. */
export async function roadmapChanges(limit = 200): Promise<RoadmapChange[]> {
  const rows = await db.roadmapChange.findMany({ orderBy: { createdAt: "desc" }, take: limit });
  return rows.map((r) => ({ id: r.id, itemKey: r.itemKey, fromStatus: r.fromStatus as RoadmapStatus, toStatus: r.toStatus as RoadmapStatus, note: r.note, evidenceUrl: r.evidenceUrl, createdAt: r.createdAt.toISOString() }));
}

/** Records a change. The previous status is read here, not taken from the request. */
export async function changeRoadmap(input: z.infer<typeof roadmapChangeSchema>, actorId: string) {
  const items = applyChanges(await roadmapChanges());
  const problem = changeProblem(items, input.itemKey, input.toStatus, input.evidenceUrl);
  if (problem) throw Errors.badRequest(PROBLEMS[problem], { reason: problem });
  const fromStatus = items.find((i) => i.key === input.itemKey)!.status;
  return db.roadmapChange.create({ data: { ...input, fromStatus, createdById: actorId } });
}
