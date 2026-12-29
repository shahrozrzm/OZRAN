"use client";
import { useTranslations } from "next-intl";
import { useWallet } from "@solana/wallet-adapter-react";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { useWalletSignIn } from "./wallet-button";

/**
 * What to know before the wallet opens, next to the button that opens it.
 * - Phantom checks a transaction on the network it is set to. A Devnet transaction fails that check while Phantom is on
 *   Mainnet, and Phantom then shows a red warning (BUG-090).
 * - `history`: a trade paid by a wallet that is not linked to the account signed in here is not in that account's
 *   history (BUG-091). The person can link it first; the trade works either way.
 */
export function SigningNotes({ network, history = false, className }: { network: "devnet" | "mainnet"; history?: boolean; className?: string }) {
  const t = useTranslations("wallet");
  const { publicKey, wallet } = useWallet();
  const { user } = useAuth();
  const link = useWalletSignIn();
  const address = publicKey?.toBase58();
  if (!address) return null;
  const phantom = network === "devnet" && /phantom/i.test(wallet?.adapter.name ?? "");
  const unlinked = history && !!user && !user.wallets.some((w) => w.address === address);
  if (!phantom && !unlinked) return null;
  return (
    <div className={cn("space-y-3", className)}>
      {phantom && <Notice tone="signal"><span data-testid="phantom-devnet-note">{t("phantomDevnet")}</span></Notice>}
      {unlinked && (
        <Notice tone="signal">
          <span data-testid="unlinked-wallet-note">{t("unlinkedTrade")}</span>
          <Button size="sm" variant="secondary" className="mt-2 flex" loading={link.busy} onClick={() => void link.run("link")} data-testid="link-before-trade">{t("linkThis")}</Button>
        </Notice>
      )}
    </div>
  );
}
