"use client";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { useNetwork } from "@/components/providers/network-provider";
import type { NetworkId } from "@/lib/env";

/** Under the header: Devnet always says so; Mainnet says once, to a device that never chose a network, that the money is real. */
export function NetworkBanner() {
  const t = useTranslations("network");
  const { network, chosen, setNetwork } = useNetwork();
  if (network === "devnet") return <div data-network-banner role="region" aria-label={t("title")} className="border-b border-warning/20 bg-warning/5 px-4 py-1.5 text-center text-xs text-warning sm:px-6">{t("devnetBanner")}</div>;
  if (chosen) return null;
  return (
    <div data-testid="mainnet-banner" role="region" aria-label={t("title")} className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-b border-border bg-surface-2/60 px-4 py-2 text-center text-xs text-fg-muted sm:px-6">
      <span>{t("mainnetBanner")}</span>
      <span className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => setNetwork("mainnet")}>{t("understood")}</Button>
        <Button size="sm" variant="ghost" onClick={() => setNetwork("devnet")}>{t("useDevnet")}</Button>
      </span>
    </div>
  );
}

/** Pages of OZRAN's own launchpad program, which runs on Devnet only: on Mainnet they say so and offer the way there. */
export function LaunchpadNetworkGate({ children }: { children: React.ReactNode }) {
  const t = useTranslations("curves.create");
  const tn = useTranslations("network");
  const { network, setNetwork } = useNetwork();
  if (network !== "mainnet" || process.env.NEXT_PUBLIC_LAUNCHPAD_MAINNET === "true") return children;
  return (
    <div className="mx-auto max-w-lg" data-testid="launchpad-devnet-only">
      <Notice tone="signal" title={t("mainnetOffTitle")}>{t("mainnetOff")}</Notice>
      <Button className="mt-4 w-full" variant="secondary" onClick={() => setNetwork("devnet")}>{tn("useDevnet")}</Button>
    </div>
  );
}

/** In place of a sale whose program runs on another network than the one the site is set to. */
export function SaleOnOtherNetwork({ network }: { network: NetworkId }) {
  const t = useTranslations("network");
  const { setNetwork } = useNetwork();
  return (
    <div data-testid="sale-other-network">
      <Notice tone="signal">{t("saleOn", { network: network === "mainnet" ? "Mainnet" : "Devnet" })}</Notice>
      {network === "devnet" && <Button className="mt-4 w-full" variant="secondary" onClick={() => setNetwork("devnet")}>{t("useDevnet")}</Button>}
    </div>
  );
}
