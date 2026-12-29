import { z } from "zod";
import { Connection, PublicKey } from "@solana/web3.js";
import * as sq from "@sqds/multisig";
import { ok, parseJson, route, Errors, ipKey } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { requireActiveUser } from "@/lib/server/session";
import { db } from "@/lib/server/db";
import { rpc } from "@/lib/server/rpc";
import { readMultisig, readProgramConfig, unsignedTx } from "@/lib/server/vaults";
import { badRecipient, buildCreateMultisig, buildTransferProposal, buildVote, MEMBER_PERMISSIONS, pdas } from "@/lib/solana/squads";
import { TOKEN_2022_PROGRAM_ID } from "@/lib/solana/constants";
import { rpcUrlFor, publicEnv } from "@/lib/env";
import { assertServiceOpen } from "@/lib/server/mainnet-gate";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { zBaseAmount } from "@/lib/trade/validate";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), network: zNetwork, creator: zAddress, createKey: zAddress, members: z.array(zAddress).min(1).max(10), threshold: z.number().int().min(1).max(10) }),
  z.object({ action: z.literal("propose"), network: zNetwork, multisig: zAddress, member: zAddress, recipient: zAddress, amount: zBaseAmount, mint: zAddress.optional(), approve: z.boolean().default(true), memo: z.string().max(100).optional() }),
  z.object({ action: z.enum(["approve", "reject"]), network: zNetwork, multisig: zAddress, member: zAddress, index: z.string().regex(/^\d{1,18}$/) }),
  z.object({ action: z.literal("execute"), network: zNetwork, multisig: zAddress, member: zAddress, index: z.string().regex(/^\d{1,18}$/) }),
]);

/**
 * Builds UNSIGNED Squads v4 transactions. The fee payer is always the acting member's wallet,
 * which must be linked to the signed-in account. Nothing is signed or sent by the server.
 */
export const POST = route(async (req) => {
  const { user } = await requireActiveUser();
  await enforceRateLimit(`vault-build:${ipKey(req)}`, 40, 60_000);
  const b = await parseJson(req, Body);
  if (b.network === "mainnet" && !publicEnv.mainnetEnabled) throw Errors.forbidden("Mainnet is disabled on this deployment");
  // Only a new vault needs the service to be open: what an existing vault holds must stay in reach of its members.
  if (b.action === "create") assertServiceOpen("vaults", b.network);
  const actor = b.action === "create" ? b.creator : b.member;
  if (!(await db.wallet.findFirst({ where: { userId: user.id, address: actor } }))) throw Errors.forbidden("Use a wallet linked to your account");
  const payer = new PublicKey(actor);

  if (b.action === "create") {
    const cfg = await readProgramConfig(b.network);
    const members = [...new Set([b.creator, ...b.members])].map((m) => new PublicKey(m));
    if (b.threshold > members.length) throw Errors.badRequest("Threshold cannot exceed the number of members");
    const built = buildCreateMultisig({ creator: payer, createKey: new PublicKey(b.createKey), members, threshold: b.threshold, treasury: cfg.treasury, network: b.network });
    return ok({ ...(await unsignedTx(b.network, payer, built.instructions)), multisig: built.multisigPda.toBase58(), vault: built.vaultPda.toBase58(), creationFeeLamports: cfg.creationFee.toString() });
  }

  const ms = await readMultisig(b.network, b.multisig);
  if (!ms) throw Errors.badRequest("Not a Squads v4 multisig on this network");
  const me = ms.members.find((m) => m.key === actor);
  if (!me) throw Errors.forbidden("This wallet is not a member of the multisig");
  const multisigPda = new PublicKey(b.multisig);

  if (b.action === "propose") {
    if (!(me.mask & MEMBER_PERMISSIONS.initiate)) throw Errors.forbidden("This member cannot create proposals");
    const to = await rpc<{ value: { owner: string; executable: boolean } | null }>(b.network, "getAccountInfo", [b.recipient, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]);
    if (badRecipient(to.value)) throw Errors.badRequest("The recipient is not a wallet", { reason: "recipient" });
    const index = ms.transactionIndex + 1n;
    let transfer;
    if (b.mint) {
      const acc = await rpc<{ value: { owner: string; data: { parsed?: { type: string; info: { decimals: number } } } } | null }>(b.network, "getAccountInfo", [b.mint, { encoding: "jsonParsed" }]);
      if (acc.value?.data.parsed?.type !== "mint") throw Errors.badRequest("Unknown token mint");
      transfer = { kind: "spl" as const, mint: new PublicKey(b.mint), decimals: acc.value.data.parsed.info.decimals, tokenProgram: acc.value.owner === TOKEN_2022_PROGRAM_ID ? ("TOKEN_2022" as const) : ("SPL_TOKEN" as const), recipient: new PublicKey(b.recipient), amount: BigInt(b.amount) };
    } else transfer = { kind: "sol" as const, recipient: new PublicKey(b.recipient), amount: BigInt(b.amount) };
    const ixs = buildTransferProposal({ multisigPda, member: payer, transactionIndex: index, transfer, approve: b.approve && !!(me.mask & MEMBER_PERMISSIONS.vote), memo: b.memo });
    return ok({ ...(await unsignedTx(b.network, payer, ixs)), transactionIndex: index.toString(), vault: pdas(multisigPda).vault.toBase58() });
  }

  const index = BigInt(b.index);
  if (b.action === "execute") {
    if (!(me.mask & MEMBER_PERMISSIONS.execute)) throw Errors.forbidden("This member cannot execute");
    const { instruction } = await sq.instructions.vaultTransactionExecute({ connection: new Connection(rpcUrlFor(b.network), "confirmed"), multisigPda, transactionIndex: index, member: payer });
    return ok(await unsignedTx(b.network, payer, [instruction]));
  }
  if (!(me.mask & MEMBER_PERMISSIONS.vote)) throw Errors.forbidden("This member cannot vote");
  return ok(await unsignedTx(b.network, payer, buildVote({ multisigPda, member: payer, transactionIndex: index, decision: b.action })));
});
