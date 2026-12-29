"use client";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { api, ClientApiError } from "@/lib/client/api";
import { useAuth } from "@/components/providers/auth-provider";
import { useWalletSignIn } from "@/components/shell/wallet-button";

/**
 * Tells the server about a confirmed trade. It reads the transaction itself, writes the fee receipt for everybody and
 * the history for a signed-in person's own linked wallets. A trade that does not get into that history is said, with a
 * way to put it there (BUG-091: the refusal was swallowed and the trade was simply missing). Never throws.
 */
export function useRecordTrade() {
  const t = useTranslations("wallet");
  const { user } = useAuth();
  const link = useWalletSignIn();
  return async function record(signature: string, network: "devnet" | "mainnet"): Promise<void> {
    const send = () => api("/api/trade/record", { method: "POST", json: { signature, network }, keepalive: true });
    const again = () => void send().then(() => toast.success(t("tradeRecorded")), (e: Error) => toast.error(e.message));
    try {
      await send();
    } catch (e) {
      if (!user) return; // nothing is missing for someone without an account
      const unlinked = e instanceof ClientApiError && e.status === 403;
      toast.warning(t(unlinked ? "tradeNotLinked" : "tradeNotRecorded"), {
        duration: 30_000,
        action: unlinked
          ? { label: t("linkThis"), onClick: () => void link.run("link").then((ok) => { if (ok) again(); }) }
          : { label: t("recordAgain"), onClick: again },
      });
    }
  };
}
