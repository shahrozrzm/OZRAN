import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { ReportAction, ReportStatus, ReportTarget } from "@/lib/content-reports";
import { serverEnv, type NetworkId } from "@/lib/env";
import { staffMessage } from "@/lib/ops/staff";
import { audit } from "./audit";
import { db } from "./db";
import { Errors } from "./api-errors";
import { notify } from "./notify";
import { transitionProject } from "./projects";
import { hostedNames, putBackPictures, takeDownPictures, UNDO_DAYS } from "./takedown";

/**
 * Reports about content and its removal (Acceptable Use Policy, "Reporting" and "Enforcement").
 *
 * What OZRAN can remove is what it shows and hosts itself: a project's page, the description, links and pictures of a
 * token made here, and a launch's place in the lists. A token, its name and its symbol are on the blockchain and stay.
 * A launch's page stays open too, because people who hold the token must be able to sell.
 */
export const STAFF_MESSAGES_PER_HOUR = 10;
/** Open reports kept about one thing. More would tell staff nothing new. */
const OPEN_PER_TARGET = 20;

type Ref = { targetType: string; targetId: string };
type Found = { type: ReportTarget; id: string; network: NetworkId; gone: boolean };

/** The public thing a visitor means: a listed project (id or slug), a launch (its account) or a token made here (its mint). */
async function findTarget(type: ReportTarget, ref: string, network: NetworkId): Promise<Found | null> {
  if (type === "project") {
    const p = await db.project.findFirst({ where: { OR: [{ id: ref }, { slug: ref }], status: "APPROVED" }, select: { id: true, network: true } });
    return p && { type, id: p.id, network: p.network, gone: false };
  }
  const token = type === "token" ? await db.token.findUnique({ where: { mint_network: { mint: ref, network } }, select: { id: true, metadata: { select: { removedAt: true } } } }) : null;
  if (token) return { type, id: token.id, network, gone: !!token.metadata?.removedAt };
  // A token made elsewhere can still have been launched here.
  const curve = await db.bondingCurve.findUnique({ where: type === "token" ? { mint_network: { mint: ref, network } } : { address_network: { address: ref, network } }, select: { id: true, hidden: true, imageUrl: true } });
  return curve && { type: "curve", id: curve.id, network, gone: curve.hidden && !curve.imageUrl };
}

/** Saves a report. Returns null when there is nothing new: already removed, already reported by this account, or reported often enough. */
export async function saveReport(r: { type: ReportTarget; ref: string; network: NetworkId; reason: string; details: string | null; reporterId: string | null }) {
  const target = await findTarget(r.type, r.ref, r.network);
  if (!target) throw Errors.notFound(r.type === "project" ? "Project" : "Token");
  if (target.gone) return null;
  const open = await db.contentReport.findMany({ where: { targetType: target.type, targetId: target.id, status: "open" }, take: OPEN_PER_TARGET, select: { reporterId: true } });
  if (open.length >= OPEN_PER_TARGET || (r.reporterId && open.some((o) => o.reporterId === r.reporterId))) return null;
  await db.contentReport.create({ data: { targetType: target.type, targetId: target.id, network: target.network, reason: r.reason, details: r.details, reporterId: r.reporterId } });
  return { ...target, open: open.length + 1 };
}

/** Never the reporter's words or name, nor the reported text: the message leaves OZRAN. */
export const tellStaffOfReport = (r: Found & { reason: string; open: number }) => staffMessage("report", STAFF_MESSAGES_PER_HOUR, [
  `🟠 OZRAN REPORT · ${r.reason}`,
  `about: ${r.type === "curve" ? "launch" : r.type} · ${r.network}${r.open > 1 ? ` · ${r.open} open reports about it` : ""}`,
  `${serverEnv().appUrl.replace(/\/$/, "")}/app/admin?tab=reported`,
]);

const KEPT = ["description", "image", "banner", "website", "twitter", "telegram", "discord"] as const;
type Removed = Record<(typeof KEPT)[number], string | null> & { launch: { hidden: boolean; imageUrl: string | null } | null };

/** A token made here and its launch belong together: removing one removes the other. */
async function tokenAndLaunch({ targetType, targetId }: Ref) {
  const byToken = targetType === "token";
  const [token0, curve0] = await Promise.all([
    byToken ? db.token.findUnique({ where: { id: targetId }, include: { metadata: true } }) : null,
    byToken ? null : db.bondingCurve.findUnique({ where: { id: targetId } }),
  ]);
  const one = token0 ?? curve0;
  if (!one) throw Errors.notFound("Token");
  const mint_network = { mint: one.mint, network: one.network };
  const token = token0 ?? await db.token.findUnique({ where: { mint_network }, include: { metadata: true } });
  const curve = curve0 ?? await db.bondingCurve.findUnique({ where: { mint_network } });
  const ownerId = token?.creatorId ?? (curve && (await db.wallet.findUnique({ where: { address: curve.creator }, select: { userId: true } }))?.userId) ?? null;
  const href = token ? `/app/tokens/${token.id}` : `/app/launchpad/curves/${curve!.address}`;
  return { token, curve, ownerId, href, name: token?.name ?? curve?.tokenName ?? one.mint, mint: one.mint, refs: [...(token ? [{ targetType: "token", targetId: token.id }] : []), ...(curve ? [{ targetType: "curve", targetId: curve.id }] : [])] };
}

/** `href`: where the owner sees what happened. */
type Outcome = { name: string; ownerId: string | null; href: string; refs: Ref[]; meta: Record<string, string | string[]> };

/**
 * Removes what a report is about. Safe to repeat: when a step fails, staff press again and only the missing steps happen.
 * The texts and the pictures are kept for UNDO_DAYS where nobody but the database sees them.
 */
export async function removeContent(ref: Ref, byId: string, reason: string): Promise<Outcome> {
  if (ref.targetType === "project") {
    const p = await db.project.findUnique({ where: { id: ref.targetId }, select: { id: true, slug: true, name: true, status: true, ownerId: true, logoUrl: true, bannerUrl: true } });
    if (!p) throw Errors.notFound("Project");
    if (p.status !== "SUSPENDED") await transitionProject(p.id, p.status, "SUSPENDED", { data: { featured: false, reviewNote: reason, reviewedById: byId, reviewedAt: new Date() }, note: reason, reviewerId: byId });
    const pictures = hostedNames([p.logoUrl, p.bannerUrl]);
    await takeDownPictures(pictures, byId);
    return { name: p.name, ownerId: p.ownerId, href: `/app/launchpad/${p.slug}`, refs: [ref], meta: { pictures } };
  }
  const { token, curve, mint, ...rest } = await tokenAndLaunch(ref);
  const m = token?.metadata;
  const before = m?.removedAt ? (m.removedContent as Removed | null) : m ? { ...(Object.fromEntries(KEPT.map((k) => [k, m[k]])) as Omit<Removed, "launch">), launch: curve && { hidden: curve.hidden, imageUrl: curve.imageUrl } } : null;
  await db.$transaction([
    ...(m && !m.removedAt ? [db.tokenMetadata.updateMany({ where: { id: m.id, removedAt: null }, data: { ...Object.fromEntries(KEPT.map((k) => [k, null])), removedAt: new Date(), removedContent: before! } })] : []),
    ...(curve ? [db.bondingCurve.updateMany({ where: { id: curve.id }, data: { hidden: true, imageUrl: null } })] : []),
  ]);
  const pictures = hostedNames([before?.image, before?.banner, before?.launch?.imageUrl, curve?.imageUrl]);
  await takeDownPictures(pictures, byId);
  return { ...rest, meta: { mint, pictures } };
}

/** Puts back what removeContent took away. A project returns to review; it is not listed again without a fresh decision. */
export async function restoreContent(ref: Ref, byId: string, reason: string): Promise<Outcome> {
  if (ref.targetType === "project") {
    const p = await db.project.findUnique({ where: { id: ref.targetId }, select: { id: true, slug: true, name: true, status: true, ownerId: true, logoUrl: true, bannerUrl: true } });
    if (!p) throw Errors.notFound("Project");
    const pictures = hostedNames([p.logoUrl, p.bannerUrl]);
    await putBackPictures(pictures);
    if (p.status === "SUSPENDED") await transitionProject(p.id, "SUSPENDED", "PENDING_REVIEW", { data: { reviewNote: reason, reviewedById: byId, reviewedAt: new Date() }, note: reason, reviewerId: byId });
    return { name: p.name, ownerId: p.ownerId, href: `/app/launchpad/${p.slug}`, refs: [ref], meta: { pictures } };
  }
  const { token, curve, mint, ...rest } = await tokenAndLaunch(ref);
  const m = token?.metadata;
  const kept = m?.removedContent as Removed | null | undefined;
  const { launch, ...texts } = kept ?? { launch: null };
  const pictures = hostedNames([kept?.image, kept?.banner, launch?.imageUrl]);
  await putBackPictures(pictures);
  await db.$transaction([
    ...(m?.removedAt ? [db.tokenMetadata.updateMany({ where: { id: m.id }, data: { ...texts, removedAt: null, removedContent: Prisma.DbNull } })] : []),
    ...(curve ? [db.bondingCurve.updateMany({ where: { id: curve.id }, data: launch ?? { hidden: false } })] : []),
  ]);
  return { ...rest, meta: { mint, pictures } };
}

const undoUntil = (handledAt: Date) => new Date(handledAt.getTime() + UNDO_DAYS * 86_400_000);
const AUDIT = { remove: "content.removed", restore: "content.restored", reject: "content.report_rejected" } as const;
const AUDIT_TARGET: Record<string, string> = { project: "Project", token: "Token", curve: "BondingCurve" };

/**
 * One decision of staff. It answers every open report about the same thing, is written to the audit log (what and why,
 * never the removed text), and is told to the owner of the content and to the signed-in people who reported it.
 */
export async function decideReport(id: string, action: ReportAction, by: { id: string; ip: string }, note: string) {
  const r = await db.contentReport.findUnique({ where: { id } });
  if (!r) throw Errors.notFound("Report");
  const from: ReportStatus = action === "restore" ? "removed" : "open";
  const taken = () => Errors.conflict("This report was already decided. Reload the page.");
  if (r.status !== from) throw taken();
  if (action === "restore" && undoUntil(r.handledAt!) < new Date()) throw Errors.badRequest(`Content can be put back within ${UNDO_DAYS} days of its removal`);
  const isProject = r.targetType === "project";
  const o = action === "remove" ? await removeContent(r, by.id, note) : action === "restore" ? await restoreContent(r, by.id, note) : await subjectOf(r);
  const closed = await db.contentReport.updateManyAndReturn({
    where: { status: from, OR: o.refs.map(({ targetType, targetId }) => ({ targetType, targetId })) },
    data: { status: action === "remove" ? "removed" : "rejected", handledById: by.id, handledAt: new Date(), decision: note }, select: { reporterId: true },
  });
  if (!closed.length) throw taken(); // two people pressed at once: the other one's decision is recorded
  await audit({
    action: AUDIT[action], category: "admin", severity: action === "reject" ? "info" : "warning", actorId: by.id, ip: by.ip,
    targetType: AUDIT_TARGET[r.targetType], targetId: r.targetId, meta: { ...o.meta, network: r.network, reports: closed.length, reason: r.reason, note },
  });
  if (action !== "reject" && o.ownerId) {
    const key = action === "remove" ? (isProject ? "projectSuspended" : "contentRemoved") : isProject ? "projectReinstated" : "contentRestored";
    await notify(o.ownerId, isProject ? "PROJECT_UPDATE" : "ACCOUNT_UPDATE", { title: `notifications.${key}.title`, body: `notifications.${key}.body`, data: { name: o.name, reason: note }, href: o.href }, { always: true });
  }
  const reporters = action === "restore" ? [] : [...new Set(closed.flatMap((c) => c.reporterId ?? []))];
  const key = action === "remove" ? "reportRemoved" : "reportRejected";
  if (reporters.length) await db.notification.createMany({ data: reporters.map((userId) => ({ userId, type: "ACCOUNT_UPDATE" as const, title: `notifications.${key}.title`, body: `notifications.${key}.body`, data: { name: o.name } })) });
  return { decided: closed.length };
}

async function subjectOf(r: Ref): Promise<Outcome> {
  if (r.targetType !== "project") { const { name, ownerId, href, refs, mint } = await tokenAndLaunch(r); return { name, ownerId, href, refs, meta: { mint } }; }
  const p = await db.project.findUnique({ where: { id: r.targetId }, select: { slug: true, name: true, ownerId: true } });
  if (!p) throw Errors.notFound("Project");
  return { name: p.name, ownerId: p.ownerId, href: `/app/launchpad/${p.slug}`, refs: [r], meta: {} };
}

const PAGE = 25;
/** Staff list: the longest waiting first, with what staff need to judge the content without leaving the page. */
export async function reportQueue(status: ReportStatus, page: number) {
  const where = { status };
  const [rows, total, counts] = await Promise.all([
    db.contentReport.findMany({ where, orderBy: status === "open" ? { createdAt: "asc" } : { handledAt: "desc" }, take: PAGE, skip: (page - 1) * PAGE, include: { reporter: { select: { id: true, username: true, profile: { select: { displayName: true } } } } } }),
    db.contentReport.count({ where }),
    db.contentReport.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const ids = (type: ReportTarget) => ({ id: { in: [...new Set(rows.filter((r) => r.targetType === type).map((r) => r.targetId))] } });
  const [projects, tokens, curves] = await Promise.all([
    db.project.findMany({ where: ids("project"), select: { id: true, slug: true, name: true, tokenSymbol: true, status: true, description: true, logoUrl: true, website: true } }),
    db.token.findMany({ where: ids("token"), select: { id: true, mint: true, network: true, name: true, symbol: true, metadata: { select: { description: true, image: true, website: true, removedAt: true } } } }),
    db.bondingCurve.findMany({ where: ids("curve"), select: { id: true, address: true, mint: true, tokenName: true, tokenSymbol: true, imageUrl: true, hidden: true } }),
  ]);
  const seen = new Map<string, { name: string; symbol: string | null; href: string; image: string | null; text: string | null; link: string | null; off: boolean }>([
    ...projects.map((p) => [`project:${p.id}`, { name: p.name, symbol: p.tokenSymbol, href: `/app/launchpad/${p.slug}`, image: p.logoUrl, text: p.description, link: p.website, off: p.status !== "APPROVED" }] as const),
    ...tokens.map((t) => [`token:${t.id}`, { name: t.name, symbol: t.symbol, href: `/app/trust/${t.mint}?network=${t.network}`, image: t.metadata?.image ?? null, text: t.metadata?.description ?? null, link: t.metadata?.website ?? null, off: !!t.metadata?.removedAt }] as const),
    ...curves.map((c) => [`curve:${c.id}`, { name: c.tokenName ?? c.mint, symbol: c.tokenSymbol, href: `/app/launchpad/curves/${c.address}`, image: c.imageUrl, text: null, link: null, off: c.hidden }] as const),
  ]);
  return {
    items: rows.map(({ reporter, ...r }) => ({
      ...r, target: seen.get(`${r.targetType}:${r.targetId}`) ?? null, reporter: reporter && (reporter.profile?.displayName ?? reporter.username ?? reporter.id),
      undoUntil: r.status === "removed" && r.handledAt && undoUntil(r.handledAt) > new Date() ? undoUntil(r.handledAt) : null,
    })),
    total, page, pageSize: PAGE, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
  };
}
