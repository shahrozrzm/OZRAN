import { z } from "zod";
import { ok, parseJson, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork, zSignature } from "@/lib/server/validators";
import { recordUserMigration } from "@/lib/server/curve-migrator";

/** Public: someone completed the (permissionless) migration from their own wallet; the server checks it on chain. */
export const POST = route<{ params: Promise<{ address: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`curve-migrate:${clientIp(req)}`, 10, 60_000);
  const address = zAddress.parse((await params).address);
  const b = await parseJson(req, z.object({ network: zNetwork, signature: zSignature }));
  return ok({ migrated: await recordUserMigration(b.network, address, b.signature, "user") });
});
