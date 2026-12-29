import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { Errors } from "./api";
import { hasStaffAccess } from "./second-factor";
import { getSession } from "./session";

/**
 * Load a project by id or slug, enforcing visibility: approved → public; otherwise owner or moderators only.
 * forEdit: only the owner, not on a suspended project, and not from a RESTRICTED account (as POST /api/projects), except
 * that allowRestricted lets a restricted owner still remove their own draft.
 */
export async function loadProject(idOrSlug: string, opts: { forEdit?: boolean; allowRestricted?: boolean } = {}) {
  const project = await db.project.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
    include: { launches: { orderBy: { startsAt: "desc" } }, owner: { select: { id: true, profile: { select: { displayName: true } } } } },
  });
  if (!project) throw Errors.notFound("Project");
  const ctx = await getSession();
  const isOwner = ctx?.user.id === project.ownerId;
  const isMod = !!ctx && (await hasStaffAccess(ctx, "admin.projects.view"));
  if (opts.forEdit) {
    if (!ctx) throw Errors.unauthorized();
    if (!isOwner) throw Errors.forbidden();
    if (ctx.user.status === "RESTRICTED" && !opts.allowRestricted) throw Errors.forbidden("Your account is restricted. Contact support.");
    if (project.status === "SUSPENDED") throw Errors.forbidden("Suspended projects cannot be edited");
  } else if (project.status !== "APPROVED" && !isOwner && !isMod) throw Errors.notFound("Project");
  const canModerate = isMod && !!ctx?.permissions.includes("admin.projects.moderate");
  return { project, ctx, isOwner, isMod, canModerate };
}

/** A listing as everybody may see it: without the moderators' note to the owner and who wrote it (BUG-085). */
export function publicProject<T extends { reviewNote: string | null; reviewedById: string | null }>(p: T) {
  return { ...p, reviewNote: null, reviewedById: null };
}

type ProjectStatus = "DRAFT" | "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "SUSPENDED";

/**
 * Moves a project from one status to another and records it in the public review history, atomically: the update only
 * applies while the project is still in `from`. Two clicks, two moderators, or an owner edit racing a decision cannot
 * both apply (the loser gets 409), so a transition is never recorded twice or approved on a stale status.
 * `seen`: only while the project is also unchanged since that moment. `within`: as part of a transaction already open.
 */
export async function transitionProject(
  id: string,
  from: ProjectStatus,
  to: ProjectStatus,
  opts: { data?: Record<string, unknown>; note?: string | null; checklist?: Record<string, boolean>; reviewerId?: string | null; seen?: Date } = {},
  within?: Prisma.TransactionClient,
) {
  const work = async (tx: Prisma.TransactionClient) => {
    const res = await tx.project.updateMany({ where: { id, status: from, ...(opts.seen ? { updatedAt: opts.seen } : {}) }, data: { ...opts.data, status: to } });
    if (res.count === 0) throw Errors.conflict("The project changed in the meantime. Reload and try again.");
    if (from !== to) await tx.projectReview.create({ data: { projectId: id, fromStatus: from, toStatus: to, note: opts.note ?? null, checklist: opts.checklist ?? undefined, reviewerId: opts.reviewerId ?? null } });
    return tx.project.findUniqueOrThrow({ where: { id } });
  };
  return within ? work(within) : db.$transaction(work);
}

/**
 * Holds the project's row until the transaction ends and returns its status now. For writes to rows that belong to the
 * project (its sale plan), so that they cannot slip in beside a moderator's decision or happen twice.
 */
export async function lockProject(tx: Prisma.TransactionClient, id: string): Promise<ProjectStatus> {
  const [row] = await tx.$queryRaw<{ status: ProjectStatus }[]>`SELECT "status"::text AS "status" FROM "Project" WHERE "id" = ${id} FOR NO KEY UPDATE`;
  if (!row) throw Errors.notFound("Project");
  return row.status;
}

/** An owner edit to an approved listing sends it back to review (recorded in the history like any other change). */
export const EDITED_BACK_TO_REVIEW = "Edited by the owner after approval; back in review.";
