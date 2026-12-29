import "server-only";
import { z } from "zod";
import { db } from "./db";
import { notifyNews } from "./news";
import {
  ANNOUNCEMENT_CATEGORIES, ANNOUNCEMENT_STAGES, ANNOUNCEMENT_STATES, ANNOUNCEMENT_TOPICS, EXTRA_LINK_KINDS,
  cleanExtraLink, cleanSourceUrl, type AnnouncementTopic, type ExtraLinks,
} from "@/lib/site-content";
import { HUB_OPTIONAL, readHubSettings } from "@/lib/token-hub";

const fields = {
  topic: z.enum(ANNOUNCEMENT_TOPICS),
  category: z.enum(ANNOUNCEMENT_CATEGORIES),
  stage: z.enum(ANNOUNCEMENT_STAGES).nullable(),
  title: z.string().trim().min(3).max(140),
  body: z.string().trim().min(3).max(4000),
  sourceUrl: z.string().trim().max(300).nullable().transform((v, ctx) => {
    if (!v) return null;
    const url = cleanSourceUrl(v);
    if (!url) ctx.addIssue({ code: "custom", message: "The source must be an https:// address" });
    return url;
  }),
  state: z.enum(ANNOUNCEMENT_STATES),
};
// Strict: a publication date in the request is an error, not silently ignored. The server sets it.
export const createAnnouncementSchema = z.strictObject({ ...fields, stage: fields.stage.default(null), sourceUrl: fields.sourceUrl.default(null), state: fields.state.default("draft") });
export const updateAnnouncementSchema = z.strictObject(fields).partial();

/** Published only, newest first, without author ids. Questions for the FAQ page are not news: they are only listed when asked for. */
export async function publicAnnouncements(topic?: AnnouncementTopic, limit = 20) {
  return db.announcement.findMany({
    where: { state: "published", topic: topic ?? { not: "faq" } }, orderBy: { publishedAt: "desc" }, take: limit,
    select: { id: true, topic: true, category: true, stage: true, title: true, body: true, sourceUrl: true, publishedAt: true },
  });
}

export const createAnnouncement = (input: z.infer<typeof createAnnouncementSchema>, actorId: string) =>
  db.announcement.create({ data: { ...input, createdById: actorId, publishedAt: input.state === "published" ? new Date() : null } });

/** Returns the row before and after, or null when it does not exist. The first publication date is kept for good. */
export async function updateAnnouncement(id: string, input: z.infer<typeof updateAnnouncementSchema>) {
  return db.$transaction(async (tx) => {
    const before = await tx.announcement.findUnique({ where: { id } });
    if (!before) return null;
    const publishedAt = before.publishedAt ?? (input.state === "published" ? new Date() : null);
    return { before, after: await tx.announcement.update({ where: { id }, data: { ...input, publishedAt } }) };
  });
}

const NEWS_PAGE: Record<AnnouncementTopic, string | null> = { platform: "/community", token: "/ozran#updates", roadmap: "/roadmap", faq: null };
/** Tells readers about an announcement the first time it is published. Questions for the FAQ page are not news. */
export async function announceNews(a: { topic: string; title: string; state: string }) {
  const href = NEWS_PAGE[a.topic as AnnouncementTopic];
  if (a.state === "published" && href) await notifyNews({ key: "announcement", href, data: { headline: a.title } });
}

const HUB_KEY = "token-hub";
export const hubSettingsSchema = z.strictObject({
  hidden: z.array(z.enum(HUB_OPTIONAL)).max(HUB_OPTIONAL.length),
  progress: z.strictObject({ stage: z.enum(ANNOUNCEMENT_STAGES), note: z.string().trim().min(3).max(280) }).nullable(),
});
export const hubSettings = async () => readHubSettings((await db.systemSetting.findUnique({ where: { key: HUB_KEY } }))?.value);
/** The server dates the progress note, and only when it changes. */
export async function saveHubSettings(input: z.infer<typeof hubSettingsSchema>, actorId: string) {
  const before = await hubSettings();
  const same = input.progress && before.progress?.stage === input.progress.stage && before.progress.note === input.progress.note;
  const after = { hidden: [...new Set(input.hidden)], progress: input.progress ? { ...input.progress, at: same ? before.progress!.at : new Date().toISOString() } : null };
  await db.systemSetting.upsert({ where: { key: HUB_KEY }, create: { key: HUB_KEY, value: after, updatedById: actorId }, update: { value: after, updatedById: actorId } });
  return { before, after };
}

const LINKS_KEY = "community-links";
export const extraLinksSchema = z.strictObject(Object.fromEntries(EXTRA_LINK_KINDS.map((k) => [k, z.string().trim().max(200).transform((v, ctx) => {
  if (!v) return null;
  const url = cleanExtraLink(k, v);
  if (!url) ctx.addIssue({ code: "custom", message: "Not a page on the expected site" });
  return url;
}).optional()]))).transform((v) => Object.fromEntries(Object.entries(v).filter(([, url]) => url)) as ExtraLinks);

/** Checked again on the way out, so a value written around the API cannot put another host on the site. */
export async function extraLinks(): Promise<ExtraLinks> {
  const row = await db.systemSetting.findUnique({ where: { key: LINKS_KEY } });
  const raw = row?.value && typeof row.value === "object" ? (row.value as Record<string, unknown>) : {};
  const out: ExtraLinks = {};
  for (const k of EXTRA_LINK_KINDS) {
    const url = typeof raw[k] === "string" ? cleanExtraLink(k, raw[k]) : null;
    if (url) out[k] = url;
  }
  return out;
}

export async function saveExtraLinks(links: ExtraLinks, actorId: string) {
  await db.systemSetting.upsert({ where: { key: LINKS_KEY }, create: { key: LINKS_KEY, value: links, updatedById: actorId }, update: { value: links, updatedById: actorId } });
}
