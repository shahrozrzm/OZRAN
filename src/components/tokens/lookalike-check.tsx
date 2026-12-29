"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { BadgeCheck } from "lucide-react";
import { Notice } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { shortAddress } from "@/lib/utils";

type Res = { matches: { mint: string; name: string; symbol: string; verified: boolean; source: "ozran" | "jupiter" }[]; symbolCount: number; verifiedCount: number; incomplete?: boolean };

/** Warns when a ticker or name is already taken, so creators avoid confusing buyers (and look-alike scams stand out). */
export function LookalikeCheck({ name, symbol, network }: { name: string; symbol: string; network: "devnet" | "mainnet" }) {
  const t = useTranslations("creator.lookalike");
  const [q, setQ] = useState<string | null>(null);
  useEffect(() => {
    const h = setTimeout(() => setQ(symbol.trim().length >= 2 || name.trim().length >= 3 ? new URLSearchParams({ name: name.trim(), symbol: symbol.trim(), network }).toString() : null), 600);
    return () => clearTimeout(h);
  }, [name, symbol, network]);
  const { data, error } = useApi<Res>(q ? `/api/tokens/similar?${q}` : null);
  if (!q) return null;
  if (!data?.matches.length) return error || data?.incomplete ? <Notice tone="warning"><span data-testid="lookalike-unknown">{t("unknown")}</span></Notice> : null;
  return (
    <Notice tone={data.verifiedCount ? "warning" : "signal"} title={t(data.verifiedCount ? "titleVerified" : "title", { n: data.symbolCount })}>
      <p>{t("body")}</p>
      <ul className="mt-2 space-y-1" data-testid="lookalike-list">
        {data.matches.map((m) => (
          <li key={m.mint} className="flex flex-wrap items-center gap-x-2 text-xs">
            {m.verified && <BadgeCheck className="size-3.5 text-accent" />}
            <span className="font-medium">{m.name}</span><bdi dir="ltr" className="text-fg-muted">{m.symbol}</bdi>
            <a href={explorerUrl("address", m.mint, network)} target="_blank" rel="noopener noreferrer" className="font-mono text-accent hover:underline" dir="ltr">{shortAddress(m.mint, 4, 4)}</a>
            {m.source === "ozran" && <span className="text-fg-subtle">· OZRAN</span>}
          </li>
        ))}
      </ul>
    </Notice>
  );
}
