import { z } from "zod";
import { ok, parseJson, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { broadcast, notify } from "@/lib/server/notify";
import { zText } from "@/lib/server/validators";
import { transitionProject } from "@/lib/server/projects";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requirePermission("admin.projects.moderate");
  const { id } = await params;
  const b = await parseJson(req, z.object({
    decision: z.enum(["approve", "reject", "suspend", "reinstate", "feature", "unfeature"]),
    note: zText(1000).optional(),
    // `updatedAt` of the project as the reviewer has it on the screen. An approval counts only for exactly that text.
    seen: z.iso.datetime().transform((v) => new Date(v)).optional(),
    // What the reviewer looked at. Recorded with the decision; shown publicly as "checked", never as "guaranteed".
    checklist: z.record(z.enum(["identity", "website", "socials", "team", "tokenomics", "mintAuthority", "liquidityPlan", "vestingDisclosed"]), z.boolean()).optional(),
  }));
  const p = await db.project.findUnique({ where: { id } });
  if (!p) throw Errors.notFound("Project");
  if (b.decision === "reject" && !b.note) throw Errors.badRequest("A reason is required when rejecting");
  if (b.decision === "reject" && p.status !== "PENDING_REVIEW") throw Errors.badRequest("Only projects pending review can be rejected; suspend a listed project instead");
  if (b.decision === "suspend" && p.status === "SUSPENDED") throw Errors.badRequest("The project is already suspended");
  if (b.decision === "approve" && p.status !== "PENDING_REVIEW") throw Errors.badRequest("Only projects pending review can be approved");
  if (b.decision === "suspend" && !b.note) throw Errors.badRequest("A reason is required when suspending");
  if (b.decision === "reinstate" && p.status !== "SUSPENDED") throw Errors.badRequest("Only suspended projects can be reinstated");
  if (b.decision === "approve" && !b.seen) throw Errors.conflict("The project changed in the meantime. Reload and try again.");
  const data =
    b.decision === "approve" ? { status: "APPROVED" as const } :
    b.decision === "reject" ? { status: "REJECTED" as const } :
    b.decision === "suspend" ? { status: "SUSPENDED" as const, featured: false } :
    // A reinstated project goes back to review; it is not approved again without a fresh decision.
    b.decision === "reinstate" ? { status: "PENDING_REVIEW" as const } :
    { featured: b.decision === "feature" };
  if (b.decision === "feature" && p.status !== "APPROVED") throw Errors.badRequest("Only approved projects can be featured");
  const meta = { reviewNote: b.note ?? p.reviewNote, reviewedById: user.id, reviewedAt: new Date() };
  // Atomic: applies only while the project still has the status read above (no double approval or broadcast).
  const toStatus = ({ approve: "APPROVED", reject: "REJECTED", suspend: "SUSPENDED", reinstate: "PENDING_REVIEW" } as const)[b.decision as "approve"] ?? null;
  const { status: _status, ...rest } = data as { status?: string; featured?: boolean };
  void _status;
  const updated = toStatus
    ? await transitionProject(id, p.status, toStatus, { data: { ...rest, ...meta }, seen: b.decision === "approve" ? b.seen : undefined, note: b.note ?? null, checklist: b.checklist, reviewerId: user.id })
    : await transitionProject(id, p.status, p.status, { data: { ...rest, ...meta } });
  const key = { approve: "projectApproved", reject: "projectRejected", suspend: "projectSuspended" }[b.decision as "approve"];
  if (key) await notify(p.ownerId, "PROJECT_UPDATE", { title: `notifications.${key}.title`, body: `notifications.${key}.body`, data: { name: p.name, reason: b.note ?? "" }, href: `/app/launchpad/${p.slug}` });
  // Tell opted-in users about a newly approved project, once (approval only happens from PENDING_REVIEW).
  if (b.decision === "approve") await broadcast("NEW_LAUNCH", { title: "notifications.newLaunch.title", body: "notifications.newLaunch.body", data: { name: p.name }, href: `/app/launchpad/${p.slug}` }, { excludeUserId: p.ownerId });
  await audit({ action: `admin.project.${b.decision}`, category: "admin", actorId: user.id, targetType: "Project", targetId: id, severity: b.decision === "suspend" ? "warning" : "info", meta: { note: b.note ?? null } });
  return ok({ project: serialize(updated) });
});
