"use client";
import { useTranslations } from "next-intl";
import { useNetwork } from "@/components/providers/network-provider";
import { cn } from "@/lib/utils";
import { FlaskConical, Route, Scale, Wallet } from "lucide-react";

const ITEMS = [
  { k: "route", icon: Route },
  { k: "simulate", icon: FlaskConical },
  { k: "impact", icon: Scale },
  { k: "wallet", icon: Wallet },
] as const;

/** What happens before any swap is signed. Shown under the order form. */
export function TradeSafety({ className }: { className?: string }) {
  const t = useTranslations("trade.safety");
  const { network } = useNetwork();
  // Devnet swaps go straight to Raydium pools, so the Jupiter routing point only applies on Mainnet.
  const items = network === "mainnet" ? ITEMS : ITEMS.filter((it) => it.k !== "route");
  return (
    <ul className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1", className)} data-testid="trade-safety">
      {items.map((it) => (
        <li key={it.k} className="flex items-start gap-3 rounded-2xl border border-border bg-surface/60 p-4">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-2"><it.icon className="size-4 text-accent" /></span>
          <span className="min-w-0"><span className="block text-sm font-medium">{t(`${it.k}.title`)}</span><span className="mt-0.5 block text-xs leading-relaxed text-fg-muted">{t(`${it.k}.body`)}</span></span>
        </li>
      ))}
    </ul>
  );
}
