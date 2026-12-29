import { ok, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { serverEnv } from "@/lib/env";
import { PAYMENT, receiptsOf } from "@/lib/server/fee-receipts";

/** One receipt, with what was paid back of it and the issuer details configured for this deployment. Owner only. */
export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user } = await requireUser();
  const r = await db.feeReceipt.findFirst({ where: { id: (await params).id, ...(await receiptsOf(user.id)) }, include: { refunds: PAYMENT.refunds } });
  if (!r) throw Errors.notFound("Receipt");
  const env = serverEnv();
  return ok(serialize({ receipt: r, issuer: { name: env.legalName || null, address: env.legalAddress || null, registration: env.legalRegistration || null } }));
});
