"use client";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useApi } from "@/lib/client/use-fetch";
import { cn } from "@/lib/utils";
import { useNetwork } from "@/components/providers/network-provider";

/** Live slot of the network the app is on, read through OZRAN's API: a quiet proof the app is talking to the real chain. */
export function NetworkPulse({ className }: { className?: string }) {
  const t = useTranslations("landing.network");
  const locale = useLocale();
  const { network } = useNetwork();
  const devnet = network === "devnet";
  const { data, error } = useApi<{ slot: number }>(`/api/platform/network${devnet ? "?network=devnet" : ""}`, { refreshMs: 30_000 });
  const down = !!error && !data;
  return (
    <Link href="/status" className={cn("flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-[11px] text-fg-muted transition-colors hover:border-border-strong hover:text-fg", className)} data-testid="network-pulse">
      <span className="relative flex size-2 shrink-0">
        {!down && data && <span className="absolute inline-flex size-full animate-ping rounded-full bg-positive opacity-60" />}
        <span className={cn("relative inline-flex size-2 rounded-full", down ? "bg-warning" : data ? "bg-positive" : "bg-fg-subtle")} />
      </span>
      <span className="truncate">{t(devnet ? "devnet" : "mainnet")}</span>
      <span className="ms-auto shrink-0 font-mono tabular text-fg-subtle" dir="ltr">{down ? "—" : data ? `#${new Intl.NumberFormat(locale).format(data.slot)}` : "…"}</span>
    </Link>
  );
}
