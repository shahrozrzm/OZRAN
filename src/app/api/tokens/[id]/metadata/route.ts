import { ownTokenWhere } from "@/lib/server/token-ref";
import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireActiveUser } from "@/lib/server/session";
import { limitAccountWrites } from "@/lib/server/write-limits";
import { audit } from "@/lib/server/audit";
import { readMintState } from "@/lib/server/token-onchain";
import { zOptUrl, zText } from "@/lib/server/validators";

/**
 * Edit off-chain metadata (description, image, links) served from the token's metadata URI.
 * Allowed only while the on-chain metadata is mutable and its update authority is one of the
 * user's wallets — an "immutable" token must not have silently changing metadata.
 */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireActiveUser();
  await limitAccountWrites(user.id);
  const { id } = await params;
  const b = await parseJson(req, z.object({
    description: zText(1000).optional(),
    image: z.string().trim().max(300).refine((u) => u === "" || /^https:\/\//.test(u) || /^\/api\/uploads\/[a-f0-9]{32}\.(png|jpg|webp|gif)$/.test(u), "Invalid image").optional(),
    website: zOptUrl, twitter: zOptUrl, telegram: zOptUrl, discord: zOptUrl,
  }));
  const token = await db.token.findFirst({ where: ownTokenWhere(id, user.id), include: { metadata: true } });
  if (!token?.metadata) throw Errors.notFound("Token");
  const removed = () => Errors.forbidden("OZRAN removed the description, links and pictures of this token. Contact support if you think this is a mistake.");
  if (token.metadata.removedAt) throw removed();
  const state = await readMintState(token.network, token.mint, token.program);
  // Only the real metadata update authority counts. For Token-2022 the metadata-pointer authority alone is not enough:
  // a token whose update authority was revoked is presented as immutable even if its pointer authority remains.
  const authority = state && (token.program === "TOKEN_2022" ? (state.hasUpdateAuthority ? state.updateAuthority : null) : state.updateAuthority);
  if (!state?.isMutable || !authority) throw Errors.forbidden("Metadata is immutable on-chain");
  if (!(await db.wallet.findFirst({ where: { userId: user.id, address: authority } }))) throw Errors.forbidden("The metadata update authority is not one of your wallets");
  const { count } = await db.tokenMetadata.updateMany({
    where: { id: token.metadata.id, removedAt: null }, // staff may have removed it while the chain was being read
    data: { description: b.description ?? token.metadata.description, image: b.image === undefined ? token.metadata.image : b.image || null, website: b.website ?? null, twitter: b.twitter ?? null, telegram: b.telegram ?? null, discord: b.discord ?? null },
  });
  if (!count) throw removed();
  await audit({ action: "token.metadata_updated", category: "user", actorId: user.id, targetType: "Token", targetId: token.id });
  return ok({ metadata: await db.tokenMetadata.findUniqueOrThrow({ where: { id: token.metadata.id }, omit: { removedContent: true } }) });
});
