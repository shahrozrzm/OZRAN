import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireActiveUser } from "@/lib/server/session";
import { limitAccountWrites } from "@/lib/server/write-limits";
import { audit } from "@/lib/server/audit";
import { isDuplicate, onceMore } from "@/lib/server/db-errors";
import { zText, zOptUrl } from "@/lib/server/validators";

const Body = z.object({
  displayName: zText(64).optional(),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/, "3–24 characters: a–z, 0–9, underscore").optional().or(z.literal("")),
  bio: zText(280).optional(),
  avatarUrl: zOptUrl,
});

export const PATCH = route(async (req) => {
  const { user } = await requireActiveUser();
  await limitAccountWrites(user.id);
  const b = await parseJson(req, Body);
  const taken = async () => !!b.username && !!(await db.user.findFirst({ where: { username: b.username, NOT: { id: user.id } }, select: { id: true } }));
  if (await taken()) throw Errors.conflict("Username is taken");
  // Two people can ask for the same name in the same moment: the database lets one through, the other is told the reason.
  await onceMore(() => db.$transaction([
    db.user.update({ where: { id: user.id }, data: { username: b.username === "" ? null : b.username } }),
    db.userProfile.upsert({
      where: { userId: user.id },
      update: { displayName: b.displayName || null, bio: b.bio || null, avatarUrl: b.avatarUrl ?? null },
      create: { userId: user.id, displayName: b.displayName || null, bio: b.bio || null, avatarUrl: b.avatarUrl ?? null },
    }),
  ])).catch(async (e) => { throw isDuplicate(e) && (await taken()) ? Errors.conflict("Username is taken") : e; });
  await audit({ action: "user.profile_updated", category: "user", actorId: user.id });
  return ok({ updated: true });
});
