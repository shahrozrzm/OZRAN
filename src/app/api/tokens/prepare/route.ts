import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireActiveUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { getFee } from "@/lib/server/fees";
import { metadataUri } from "@/lib/server/token-creations";
import { publicEnv } from "@/lib/env";
import { TERMS_VERSION } from "@/lib/legal";
import { ApiError } from "@/lib/server/api";
import { zAddress, zNetwork, zOptUrl, zText } from "@/lib/server/validators";
import { assertNotPaused } from "@/lib/ops/emergency";

const bytes = (max: number) => z.string().trim().min(1).refine((s) => Buffer.byteLength(s, "utf8") <= max, `At most ${max} bytes`);
const Body = z.object({
  network: zNetwork,
  program: z.enum(["SPL_TOKEN", "TOKEN_2022"]),
  wallet: zAddress,
  /**
   * The new mint's address (its keypair stays in the browser). Known before signing, so the server can find the
   * creation transaction on chain if the page is closed before it reports back (BUG-005). Optional for older pages.
   */
  mint: zAddress.optional(),
  name: bytes(32),
  symbol: bytes(10).refine((s) => /^[\p{L}\p{N}$._-]+$/u.test(s), "Letters, numbers and $ . _ - only"),
  decimals: z.number().int().min(0).max(9),
  supply: z.string().regex(/^[1-9]\d{0,19}$/, "Supply must be a positive integer in base units").refine((s) => BigInt(s) <= 18_446_744_073_709_551_615n, "Supply exceeds the u64 maximum"),
  description: zText(1000).optional(),
  image: z.string().trim().max(300).refine((u) => u === "" || /^https:\/\//.test(u) || /^\/api\/uploads\/[a-f0-9]{32}\.(png|jpg|webp|gif)$/.test(u), "Invalid image").optional(),
  website: zOptUrl,
  twitter: zOptUrl,
  telegram: zOptUrl,
  discord: zOptUrl,
  category: zText(32).optional(),
  revokeMint: z.boolean(),
  revokeFreeze: z.boolean(),
  immutableMeta: z.boolean(),
  mainnetAcknowledged: z.boolean().optional(),
  /** The exact fee (lamports) the user saw and agreed to. Required whenever a fee applies. */
  acceptedFeeLamports: z.string().regex(/^\d{1,20}$/).optional(),
});

/** Step 1 of creation: store the draft and metadata, and return the server-computed fee and metadata URI. */
export const POST = route(async (req) => {
  await assertNotPaused("tokenCreation");
  const { user } = await requireActiveUser();
  await enforceRateLimit(`token-prepare:${user.id}`, 20, 60 * 60_000);
  const b = await parseJson(req, Body);
  if (b.network === "mainnet" && !publicEnv.mainnetEnabled) throw Errors.forbidden("Mainnet is disabled on this deployment");
  if (b.network === "mainnet" && !b.mainnetAcknowledged) throw Errors.badRequest("Mainnet creation must be acknowledged");
  const owns = await db.wallet.findFirst({ where: { userId: user.id, address: b.wallet } });
  if (!owns) throw Errors.forbidden("This wallet is not linked to your account. Link it in Settings → Wallet first.");

  const configured = await getFee("token_creation", b.network);
  // The treasury paying itself is not a fee (and would not show as a balance increase on-chain).
  const fee = configured.treasury === b.wallet ? { ...configured, lamports: 0n, treasury: null } : configured;
  // Consent: the user must have agreed to this exact amount. If the fee changed since they saw it, stop and show the new one.
  if (fee.lamports > 0n && b.acceptedFeeLamports !== fee.lamports.toString()) {
    throw new ApiError(409, "FEE_CHANGED", "The platform fee changed. Review the new amount before continuing.", { lamports: fee.lamports.toString() });
  }
  const creation = await db.$transaction(async (tx) => {
    const meta = await tx.tokenMetadata.create({
      data: { name: b.name, symbol: b.symbol, description: b.description || null, image: b.image || null, website: b.website || null, twitter: b.twitter || null, telegram: b.telegram || null, discord: b.discord || null, category: b.category || null },
    });
    return tx.tokenCreation.create({
      data: {
        userId: user.id, network: b.network, program: b.program, wallet: b.wallet, mint: b.mint ?? null,
        decimals: b.decimals, totalSupply: b.supply, initialMint: b.supply,
        revokeMint: b.revokeMint, revokeFreeze: b.revokeFreeze, immutableMeta: b.immutableMeta,
        feeLamports: fee.lamports, feeTreasury: fee.treasury, metadataId: meta.id,
        feeAcceptedAt: fee.lamports > 0n ? new Date() : null, termsVersion: TERMS_VERSION,
      },
    });
  });
  return ok({ creationId: creation.id, uri: metadataUri(creation.metadataId), fee: { lamports: fee.lamports.toString(), treasury: fee.treasury } }, { status: 201 });
});
