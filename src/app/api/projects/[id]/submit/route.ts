import { ok, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { rpc } from "@/lib/server/rpc";
import { loadProject } from "@/lib/server/projects";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { project, ctx } = await loadProject((await params).id, { forEdit: true });
  if (!["DRAFT", "REJECTED"].includes(project.status)) throw Errors.badRequest(`Project is ${project.status.toLowerCase().replace("_", " ")}`);
  if (project.tokenMint) {
    const r = await rpc<{ value: { data: { parsed?: { type: string } } } | null }>(project.network, "getAccountInfo", [project.tokenMint, { encoding: "jsonParsed" }]);
    if (r.value?.data.parsed?.type !== "mint") throw Errors.badRequest(`The token mint does not exist on ${project.network}`);
  }
  const p = await db.project.update({ where: { id: project.id }, data: { status: "PENDING_REVIEW", reviewNote: null } });
  await notify(ctx!.user.id, "PROJECT_UPDATE", { title: "notifications.projectSubmitted.title", body: "notifications.projectSubmitted.body", data: { name: p.name }, href: `/app/launchpad/${p.slug}` });
  await audit({ action: "project.submitted", category: "user", actorId: ctx!.user.id, targetType: "Project", targetId: p.id });
  return ok({ project: serialize(p) });
});
