/** Rules for admin-managed public content (announcements, extra community links). Shared by the server and the forms. */
export const ANNOUNCEMENT_TOPICS = ["platform", "token", "roadmap", "faq"] as const;
export const ANNOUNCEMENT_CATEGORIES = ["development", "launch", "tokenomics", "security", "liquidity", "integration", "milestone", "community", "maintenance"] as const;
export const ANNOUNCEMENT_STAGES = ["planned", "inProgress", "completed"] as const;
export const ANNOUNCEMENT_STATES = ["draft", "published", "archived"] as const;
export type AnnouncementTopic = (typeof ANNOUNCEMENT_TOPICS)[number];
export type AnnouncementCategory = (typeof ANNOUNCEMENT_CATEGORIES)[number];
export type AnnouncementStage = (typeof ANNOUNCEMENT_STAGES)[number];
export type AnnouncementState = (typeof ANNOUNCEMENT_STATES)[number];
export type PublicAnnouncement = {
  id: string; topic: AnnouncementTopic; category: AnnouncementCategory; stage: AnnouncementStage | null;
  title: string; body: string; sourceUrl: string | null; publishedAt: string;
};

/**
 * The official links are part of the code (a change is a reviewed commit), so a stolen admin session cannot swap them.
 * Administrators can add further links, but only to these kinds and only on the listed hosts.
 */
export const OFFICIAL_LINKS = {
  website: "https://ozran.nova-eb45ca.workers.dev",
  x: "https://x.com/THEOZRAN",
  telegram: "https://t.me/OZRANOfficial",
  github: "https://github.com/shahrozrzm/OZRAN",
} as const;

export const EXTRA_LINK_HOSTS = {
  telegramGroup: ["t.me"],
  discord: ["discord.gg", "discord.com"],
  youtube: ["youtube.com", "www.youtube.com"],
  medium: ["medium.com"],
  reddit: ["reddit.com", "www.reddit.com"],
  linkedin: ["linkedin.com", "www.linkedin.com"],
} as const;
export type ExtraLinkKind = keyof typeof EXTRA_LINK_HOSTS;
export const EXTRA_LINK_KINDS = Object.keys(EXTRA_LINK_HOSTS) as ExtraLinkKind[];
export type ExtraLinks = Partial<Record<ExtraLinkKind, string>>;

/** The normalised https URL, or null when it is not a page on one of the hosts allowed for this kind. */
export function cleanExtraLink(kind: ExtraLinkKind, raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  if (!(EXTRA_LINK_HOSTS[kind] as readonly string[]).includes(u.hostname)) return null;
  return u.pathname.length > 1 && u.href.length <= 200 ? u.href : null;
}

/** Announcements may cite a source on the web: https only, no credentials. */
export function cleanSourceUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" && !u.username && !u.password && u.href.length <= 300 ? u.href : null;
  } catch { return null; }
}
