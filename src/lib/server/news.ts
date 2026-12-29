import "server-only";
import { db } from "./db";
import type { Prisma } from "@/generated/prisma/client";

const MAX_READERS = 5000;
/** Accounts not seen for this long do not get news: nobody would read it, and each one is a database row. */
const ACTIVE_MS = 60 * 86_400_000;

/**
 * Puts project news (a published announcement, a roadmap change) in the notification list of every recently active
 * account that wants project updates. In the app only: no push and no e-mail, so news never interrupts anybody. One
 * insert for everyone. Never throws: the news itself is already public and in the audit log.
 */
export async function notifyNews(n: { key: "announcement" | "roadmapChanged"; href: string; data: Prisma.InputJsonObject }, tries = 3): Promise<number> {
  try {
    const users = await db.user.findMany({
      where: {
        status: { in: ["ACTIVE", "RESTRICTED"] },
        OR: [{ settings: null }, { settings: { notifyProjectUpdates: true } }],
        sessions: { some: { revokedAt: null, lastSeenAt: { gte: new Date(Date.now() - ACTIVE_MS) } } },
      },
      orderBy: { createdAt: "asc" }, take: MAX_READERS, select: { id: true },
    });
    if (!users.length) return 0;
    const r = await db.notification.createMany({ data: users.map((u) => ({ userId: u.id, type: "PROJECT_UPDATE" as const, title: `notifications.${n.key}.title`, body: `notifications.${n.key}.body`, href: n.href, data: n.data })) });
    return r.count;
  } catch (e) {
    // An account was deleted between the two queries, and the insert is all or nothing: read the list again (BUG-040).
    if ((e as { code?: string }).code === "P2003" && tries > 1) return notifyNews(n, tries - 1);
    console.error("[news] notification failed", n.key, (e as Error).message);
    return 0;
  }
}
