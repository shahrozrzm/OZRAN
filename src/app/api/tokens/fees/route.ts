import { ok, route } from "@/lib/server/api";
import { getFee } from "@/lib/server/fees";
import { zNetwork } from "@/lib/server/validators";

export const GET = route(async (req) => {
  const network = zNetwork.parse(req.nextUrl.searchParams.get("network") ?? "devnet");
  const fee = await getFee("token_creation", network);
  return ok({ network, lamports: fee.lamports.toString(), treasury: fee.treasury, configured: fee.configured });
});
