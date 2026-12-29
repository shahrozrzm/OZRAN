import { z } from "zod";
import { NATIVE_MINT } from "@solana/spl-token";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { loadProject, lockProject } from "@/lib/server/projects";
import { limitAccountWrites } from "@/lib/server/write-limits";
import { programDeployedOrUnknown, readSale } from "@/lib/server/launchpad-sale";
import { LAUNCHPAD_MAINNET_ENABLED, LAUNCHPAD_PROGRAM_ID, salePhase, serializeSale } from "@/lib/launchpad/program";
import { zAddress } from "@/lib/server/validators";
import { assertNotPaused } from "@/lib/ops/emergency";

type Ctx = { params: Promise<{ id: string }> };
const STATUS = { upcoming: "SCHEDULED", live: "LIVE", soldOut: "LIVE", succeeded: "ENDED", failed: "ENDED", cancelled: "CANCELLED", finalized: "FINALIZED" } as const;

/** Live sale state, always read from the chain (the database only mirrors it for listings). */
export const GET = route<Ctx>(async (_req, { params }) => {
  const { project } = await loadProject((await params).id);
  const network = project.network;
  const enabled = network === "devnet" || LAUNCHPAD_MAINNET_ENABLED;
  const deployed = enabled ? await programDeployedOrUnknown(network) : false;
  const launch = project.launches[0];
  const now = Math.floor(Date.now() / 1000);
  let sale = null;
  if (launch?.saleAccount && launch.saleProgramId === LAUNCHPAD_PROGRAM_ID) {
    const s = await readSale(network, launch.saleAccount);
    if (s) {
      sale = { ...serializeSale(s), phase: salePhase(s, now) };
      const status = STATUS[salePhase(s, now)];
      if (launch.status !== status || launch.totalRaised.toString() !== s.totalRaised.toString()) {
        // The chain state is returned either way; a failed mirror update is logged, not hidden (the next read retries it).
        await db.launch.update({ where: { id: launch.id }, data: { status, totalRaised: s.totalRaised.toString() } })
          .catch((e: Error) => console.error("[sale] launch mirror update failed", launch.id, e.message));
      }
    }
  }
  return ok({ programId: LAUNCHPAD_PROGRAM_ID, network, enabled, deployed, sale, now });
});

/**
 * Attach an on-chain sale to the project. Nothing from the request is trusted except the address:
 * the server reads the account and checks program, creator (one of the owner's verified wallets), token and quote mint.
 */
export const POST = route<Ctx>(async (req, { params }) => {
  await assertNotPaused("launchpadNew");
  const { project, ctx } = await loadProject((await params).id, { forEdit: true });
  await limitAccountWrites(ctx!.user.id);
  const { saleAccount } = await parseJson(req, z.object({ saleAccount: zAddress }));
  if (project.status !== "APPROVED") throw Errors.badRequest("Only approved projects can open a sale");
  if (!project.tokenMint) throw Errors.badRequest("Link the project's token mint first");
  if (project.network === "mainnet" && !LAUNCHPAD_MAINNET_ENABLED) throw Errors.forbidden("Mainnet sales are disabled until the sale program is audited");
  const existing = project.launches[0];
  if (existing?.saleAccount && existing.saleAccount !== saleAccount) throw Errors.badRequest("This project already has an on-chain sale");
  const s = await readSale(project.network, saleAccount);
  if (!s) throw Errors.badRequest("No OZRAN sale account found at that address on " + project.network);
  const wallets = await db.wallet.findMany({ where: { userId: ctx!.user.id }, select: { address: true } });
  if (!wallets.some((w) => w.address === s.creator.toBase58())) throw Errors.forbidden("The sale was created by a wallet that is not linked to your account");
  if (s.tokenMint.toBase58() !== project.tokenMint) throw Errors.badRequest("The sale is for a different token than this project");
  if (!s.quoteMint.equals(NATIVE_MINT)) throw Errors.badRequest("Only SOL sales are supported");
  const now = Math.floor(Date.now() / 1000);
  const data = {
    model: "FIXED_PRICE" as const,
    status: STATUS[salePhase(s, now)],
    acceptedMint: NATIVE_MINT.toBase58(),
    hardCap: s.hardCap.toString(), softCap: s.softCap.toString(), minContribution: s.minContribution.toString(), maxContribution: s.maxPerWallet.toString(),
    tokenAllocation: s.tokensDeposited.toString(), priceNumerator: s.rateDen.toString(), priceDenominator: s.rateNum.toString(),
    startsAt: new Date(s.startTs * 1000), endsAt: new Date(s.endTs * 1000),
    vesting: { tgePercent: s.tgeBps / 100, cliffDays: s.cliffSeconds / 86_400, durationDays: s.vestingSeconds / 86_400 },
    saleProgramId: LAUNCHPAD_PROGRAM_ID, saleAccount, totalRaised: s.totalRaised.toString(),
  };
  const launch = await db.$transaction(async (tx) => {
    // The chain was read in between: only a project that is still approved and has no other sale gets this one.
    if ((await lockProject(tx, project.id)) !== "APPROVED") throw Errors.conflict("The project changed in the meantime. Reload and try again.");
    const current = await tx.launch.findFirst({ where: { projectId: project.id }, orderBy: { startsAt: "desc" } });
    if (current?.saleAccount && current.saleAccount !== saleAccount) throw Errors.badRequest("This project already has an on-chain sale");
    return current ? tx.launch.update({ where: { id: current.id }, data }) : tx.launch.create({ data: { ...data, projectId: project.id } });
  });
  await audit({ action: "launch.sale_attached", category: "user", actorId: ctx!.user.id, targetType: "Launch", targetId: launch.id, meta: { saleAccount, network: project.network } });
  return ok({ launchId: launch.id, saleAccount });
});
