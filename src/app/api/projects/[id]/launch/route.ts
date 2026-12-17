import { ok, parseJson, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { EDITED_BACK_TO_REVIEW, loadProject, transitionProject } from "@/lib/server/projects";
import { LaunchInput } from "@/lib/launchpad/schema";

/**
 * Save the planned sale parameters (informational). Contributions only happen through an on-chain sale
 * attached with POST /api/projects/[id]/sale; after that these parameters are read from the chain.
 */
export const PUT = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { project, ctx } = await loadProject((await params).id, { forEdit: true });
  const b = await parseJson(req, LaunchInput);
  const existing = project.launches[0];
  // Once an on-chain sale exists, its parameters live on the chain and cannot be edited here.
  if (existing?.saleAccount) throw Errors.badRequest("This launch has an on-chain sale; its parameters cannot be changed");
  if (!existing && b.startsAt.getTime() < Date.now()) throw Errors.badRequest("Start time must be in the future");
  const data = { ...b, softCap: b.softCap ?? null, vesting: b.vesting ?? undefined };
  // An approved listing goes back to review BEFORE the new parameters are saved, so they are never public unreviewed.
  // If the project changed meanwhile (another edit, a moderator) this answers 409 and saves nothing; any other failure
  // also stops here instead of being ignored. If the save below then fails, the listing is only back in review.
  if (project.status === "APPROVED") await transitionProject(project.id, "APPROVED", "PENDING_REVIEW", { note: EDITED_BACK_TO_REVIEW });
  const launch = existing
    ? await db.launch.update({ where: { id: existing.id }, data })
    : await db.launch.create({ data: { ...data, projectId: project.id } });
  await audit({ action: existing ? "launch.updated" : "launch.created", category: "user", actorId: ctx!.user.id, targetType: "Launch", targetId: launch.id });
  return ok({ launch: serialize(launch) });
});
