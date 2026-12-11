import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { Errors, ok, parseJson, route } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireActiveUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { audit } from "@/lib/server/audit";
import { zAddress } from "@/lib/server/validators";
import { verifySolanaSignature } from "@/lib/auth/siws";
import { phase, voteMessage } from "@/lib/governance/message";

type Ctx = { params: Promise<{ id: string }> };

/** GET: the message to sign for a choice. POST: cast a vote signed by one of your linked wallets (one vote per account and per wallet). */
export const GET = route<Ctx>(async (req, { params }) => {
  const { user } = await requireActiveUser();
  const option = z.coerce.number().int().min(0).max(19).parse(req.nextUrl.searchParams.get("option"));
  const wallet = zAddress.parse(req.nextUrl.searchParams.get("wallet"));
  const p = await db.govProposal.findUnique({ where: { id: (await params).id } });
  if (!p || option >= p.options.length) throw Errors.notFound("Poll");
  if (!(await db.wallet.findFirst({ where: { userId: user.id, address: wallet } }))) throw Errors.forbidden("Vote with a wallet linked to your account.");
  return ok({ message: voteMessage({ proposalId: p.id, title: p.title, option, label: p.options[option], wallet }) });
});

export const POST = route<Ctx>(async (req, { params }) => {
  const { user } = await requireActiveUser();
  await enforceRateLimit(`gov-vote:${user.id}`, 20, 60_000);
  const b = await parseJson(req, z.object({ option: z.number().int().min(0).max(19), wallet: zAddress, signature: z.string().min(64).max(100) }));
  const p = await db.govProposal.findUnique({ where: { id: (await params).id } });
  if (!p || b.option >= p.options.length) throw Errors.notFound("Poll");
  if (phase(p) !== "open") throw Errors.conflict("This poll is not open for voting.");
  if (!(await db.wallet.findFirst({ where: { userId: user.id, address: b.wallet } }))) throw Errors.forbidden("Vote with a wallet linked to your account.");
  const message = voteMessage({ proposalId: p.id, title: p.title, option: b.option, label: p.options[b.option], wallet: b.wallet });
  if (!verifySolanaSignature(message, b.signature, b.wallet)) throw Errors.badRequest("The signature does not match this vote.");
  try {
    await db.govVote.create({ data: { proposalId: p.id, userId: user.id, wallet: b.wallet, option: b.option, message, signature: b.signature } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw Errors.conflict("This account or wallet has already voted in this poll.");
    throw e;
  }
  await audit({ action: "governance.voted", category: "user", actorId: user.id, targetType: "GovProposal", targetId: p.id, meta: { option: b.option } });
  return ok({ voted: true });
});
