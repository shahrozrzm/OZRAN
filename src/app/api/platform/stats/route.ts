import { ok, route } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { cached } from "@/lib/market/cache";

/** Public counts. Only verified on-chain records are counted for tokens and vaults. */
export const GET = route(async () => {
  const data = await cached("platform:stats", 60_000, async () => {
    const [users, tokens, projects, vaults] = await Promise.all([
      db.user.count({ where: { status: { not: "DELETED" } } }),
      db.token.count(),
      db.project.count({ where: { status: "APPROVED" } }),
      db.vault.count({ where: { custody: "SQUADS_V4", verifiedAt: { not: null } } }),
    ]);
    return { users, tokens, projects, vaults };
  });
  return ok(data);
});
