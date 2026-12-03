import "server-only";
import { db } from "./db";
import { Errors } from "./api";
import { getSession } from "./session";

/** Load a project by id or slug, enforcing visibility: approved → public; otherwise owner or moderators only. */
export async function loadProject(idOrSlug: string, opts: { forEdit?: boolean } = {}) {
  const project = await db.project.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
    include: { launches: { orderBy: { startsAt: "desc" } }, owner: { select: { id: true, profile: { select: { displayName: true } } } } },
  });
  if (!project) throw Errors.notFound("Project");
  const ctx = await getSession();
  const isOwner = ctx?.user.id === project.ownerId;
  const isMod = !!ctx?.permissions.includes("admin.projects.view");
  if (opts.forEdit) {
    if (!ctx) throw Errors.unauthorized();
    if (!isOwner) throw Errors.forbidden();
    if (project.status === "SUSPENDED") throw Errors.forbidden("Suspended projects cannot be edited");
  } else if (project.status !== "APPROVED" && !isOwner && !isMod) throw Errors.notFound("Project");
  const canModerate = !!ctx?.permissions.includes("admin.projects.moderate");
  return { project, ctx, isOwner, isMod, canModerate };
}
