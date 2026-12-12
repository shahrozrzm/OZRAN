import { z } from "zod";
import { ok, parseJson, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { rpc } from "@/lib/server/rpc";
import { loadProject } from "@/lib/server/projects";
import { LAUNCHPAD_TERMS_VERSION } from "@/lib/launchpad/terms";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { project, ctx } = await loadProject((await params).id, { forEdit: true });
  // The owner must accept the current Launchpad Project Terms at every submission; the version and time are stored.
  const { acceptTerms } = await parseJson(req, z.object({ acceptTerms: z.string() }));
  if (acceptTerms !== LAUNCHPAD_TERMS_VERSION) throw Errors.badRequest("Accept the current Launchpad Project Terms to submit");
  if (!["DRAFT", "REJECTED"].includes(project.status)) throw Errors.badRequest(`Project is ${project.status.toLowerCase().replace("_", " ")}`);
  if (project.tokenMint) {
    const r = await rpc<{ value: { data: { parsed?: { type: string } } } | null }>(project.network, "getAccountInfo", [project.tokenMint, { encoding: "jsonParsed" }]);
    if (r.value?.data.parsed?.type !== "mint") throw Errors.badRequest(`The token mint does not exist on ${project.network}`);
  }
  const p = await db.project.update({ where: { id: project.id }, data: { status: "PENDING_REVIEW", reviewNote: null, termsVersion: LAUNCHPAD_TERMS_VERSION, termsAcceptedAt: new Date() } });
  await db.projectReview.create({ data: { projectId: p.id, fromStatus: project.status, toStatus: "PENDING_REVIEW", note: null, reviewerId: null } });
  await notify(ctx!.user.id, "PROJECT_UPDATE", { title: "notifications.projectSubmitted.title", body: "notifications.projectSubmitted.body", data: { name: p.name }, href: `/app/launchpad/${p.slug}` });
  await audit({ action: "project.submitted", category: "user", actorId: ctx!.user.id, targetType: "Project", targetId: p.id, meta: { termsVersion: LAUNCHPAD_TERMS_VERSION } });
  return ok({ project: serialize(p) });
});
