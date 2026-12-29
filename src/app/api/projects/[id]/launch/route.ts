import { ok, parseJson, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { EDITED_BACK_TO_REVIEW, loadProject, lockProject, transitionProject } from "@/lib/server/projects";
import { limitAccountWrites } from "@/lib/server/write-limits";
import { LaunchInput } from "@/lib/launchpad/schema";

/**
 * Save the planned sale parameters (informational). Contributions only happen through an on-chain sale
 * attached with POST /api/projects/[id]/sale; after that these parameters are read from the chain.
 */
export const PUT = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { project, ctx } = await loadProject((await params).id, { forEdit: true });
  await limitAccountWrites(ctx!.user.id);
  const b = await parseJson(req, LaunchInput);
  const data = { ...b, softCap: b.softCap ?? null, vesting: b.vesting ?? undefined };
  const { launch, existing } = await db.$transaction(async (tx) => {
    // Read again under the lock: a moderator may just have decided, or a second tab may have saved a plan (BUG-043, 044).
    const status = await lockProject(tx, project.id);
    if (status === "SUSPENDED") throw Errors.forbidden("Suspended projects cannot be edited");
    const existing = await tx.launch.findFirst({ where: { projectId: project.id }, orderBy: { startsAt: "desc" } });
    // Once an on-chain sale exists, its parameters live on the chain and cannot be edited here.
    if (existing?.saleAccount) throw Errors.badRequest("This launch has an on-chain sale; its parameters cannot be changed");
    if (!existing && b.startsAt.getTime() < Date.now()) throw Errors.badRequest("Start time must be in the future");
    // An approved listing goes back to review together with the new parameters, so they are never public unreviewed. In
    // review, the project counts as changed, so a reviewer who has not seen them cannot approve.
    if (status === "APPROVED") await transitionProject(project.id, "APPROVED", "PENDING_REVIEW", { note: EDITED_BACK_TO_REVIEW }, tx);
    else await tx.project.update({ where: { id: project.id }, data: { updatedAt: new Date() } });
    const launch = existing
      ? await tx.launch.update({ where: { id: existing.id }, data })
      : await tx.launch.create({ data: { ...data, projectId: project.id } });
    return { launch, existing };
  });
  await audit({ action: existing ? "launch.updated" : "launch.created", category: "user", actorId: ctx!.user.id, targetType: "Launch", targetId: launch.id });
  return ok({ launch: serialize(launch) });
});
