import { ok, parseJson, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { rpc } from "@/lib/server/rpc";
import { cached } from "@/lib/market/cache";
import { getPairs, getToken } from "@/lib/market";
import { loadProject } from "@/lib/server/projects";
import { ProjectInput } from "@/lib/launchpad/schema";

type MintInfo = { mintAuthority: string | null; freezeAuthority: string | null; supply: string; decimals: number };

export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { project, isOwner, isMod, canModerate } = await loadProject((await params).id);
  // Token facts come from chain/market providers at request time — never from what the project typed in.
  let token: { mint: MintInfo | null; market: Awaited<ReturnType<typeof getToken>>; pairs: Awaited<ReturnType<typeof getPairs>>["pairs"] } | null = null;
  if (project.tokenMint) {
    const mint = await cached(`proj:mint:${project.network}:${project.tokenMint}`, 60_000, async () => {
      const r = await rpc<{ value: { data: { parsed?: { type: string; info: MintInfo } } } | null }>(project.network, "getAccountInfo", [project.tokenMint, { encoding: "jsonParsed" }]);
      return r.value?.data.parsed?.type === "mint" ? r.value.data.parsed.info : null;
    }).catch(() => null);
    const market = project.network === "mainnet" ? await getToken(project.tokenMint).catch(() => null) : null;
    const pairs = project.network === "mainnet" ? (await getPairs(project.tokenMint).catch(() => ({ pairs: [] }))).pairs : [];
    token = { mint, market, pairs };
  }
  return ok(serialize({ project, token, isOwner, isMod, canModerate }));
});

export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { project, ctx } = await loadProject((await params).id, { forEdit: true });
  const b = await parseJson(req, ProjectInput);
  // Editing an approved listing sends it back to review so moderators see the new content first.
  const status = project.status === "APPROVED" ? "PENDING_REVIEW" : project.status;
  const p = await db.project.update({ where: { id: project.id }, data: { ...b, tokenMint: b.tokenMint ?? null, status } });
  await audit({ action: "project.updated", category: "user", actorId: ctx!.user.id, targetType: "Project", targetId: p.id, meta: { statusBefore: project.status, statusAfter: status } });
  return ok({ project: serialize(p) });
});

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { project, ctx } = await loadProject((await params).id, { forEdit: true });
  if (!["DRAFT", "REJECTED"].includes(project.status)) throw Errors.badRequest("Only drafts or rejected projects can be deleted");
  await db.project.delete({ where: { id: project.id } });
  await audit({ action: "project.deleted", category: "user", actorId: ctx!.user.id, targetType: "Project", targetId: project.id });
  return ok({ deleted: true });
});
