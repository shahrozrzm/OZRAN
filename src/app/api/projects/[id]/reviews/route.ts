import { ok, route } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { loadProject } from "@/lib/server/projects";

/**
 * Public review history of a project: each status change, when, and what the reviewer checked. Notes are shown to
 * the owner and admins only (a rejection reason can be personal). An approval is a listing decision, not an audit.
 */
export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { project, isOwner, isMod } = await loadProject((await params).id);
  const canSeeNotes = isOwner || isMod;
  const rows = await db.projectReview.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "asc" }, take: 100 });
  return ok({
    status: project.status, reviewedAt: project.reviewedAt?.toISOString() ?? null,
    items: rows.map((r) => ({ from: r.fromStatus, to: r.toStatus, at: r.createdAt.toISOString(), checklist: r.checklist, note: canSeeNotes ? r.note : null, byReviewer: !!r.reviewerId })),
  });
});
