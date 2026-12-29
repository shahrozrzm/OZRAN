"use client";
import { useLocale, useTranslations } from "next-intl";
import { useApi } from "@/lib/client/use-fetch";
import { LAMPORTS_PER_SOL, NATIVE_MINT } from "@/lib/solana/constants";
import { creationCost } from "@/lib/solana/creation-cost";
import type { TokenPlan } from "@/lib/solana/token-builder";

/**
 * Everything the wallet pays for a new token, line by line and in total (CR-09); on Mainnet also in dollars at the
 * present price. `rent`: the network's deposits for the accounts; `feeLamports`: OZRAN's fee. null means not known (yet):
 * shown as "…" together with the total, never as "none".
 */
export function CostTable({ rent, feeLamports, program, network }: { rent: number | null; feeLamports: bigint | null; program: TokenPlan["program"]; network: "devnet" | "mainnet" }) {
  const t = useTranslations("creator.cost");
  const locale = useLocale();
  const { data } = useApi<{ prices: Record<string, { usdPrice: number }> }>(network === "mainnet" ? `/api/market/prices?ids=${NATIVE_MINT}` : null);
  const solUsd = data?.prices[NATIVE_MINT]?.usdPrice;
  const cost = creationCost(program, BigInt(rent ?? 0), feeLamports ?? 0n, network);
  const known = rent != null && feeLamports != null;
  const sol = (l: bigint) => `${(Number(l) / LAMPORTS_PER_SOL).toLocaleString(locale, { minimumFractionDigits: 6, maximumFractionDigits: 6 })} SOL`;
  const row = (key: "rent" | "network" | "metaplex" | "platform", value: string) => (
    <div className="flex justify-between gap-4"><dt className="text-fg-muted">{t(key)}</dt><dd className="shrink-0 whitespace-nowrap tabular" data-testid={`cost-${key}`}><bdi>{value}</bdi></dd></div>
  );
  return (
    <div className="rounded-xl border border-border text-sm" data-testid="creation-cost">
      <p className="border-b border-border px-4 py-3 font-medium">{t("title")}</p>
      <dl className="space-y-2 px-4 py-3">
        {row("rent", rent == null ? "…" : sol(cost.rent))}
        {row("network", sol(cost.network))}
        {cost.metaplex > 0n && row("metaplex", sol(cost.metaplex))}
        {row("platform", feeLamports == null ? "…" : cost.platform > 0n ? sol(cost.platform) : t("none"))}
        <div className="flex justify-between gap-4 border-t border-border pt-2 font-medium">
          <dt>{t("total")}</dt>
          <dd className="shrink-0 whitespace-nowrap text-end tabular">
            <bdi data-testid="cost-total">{known ? sol(cost.total) : "…"}</bdi>
            {known && solUsd != null && <span className="block text-xs font-normal text-fg-muted">≈ <bdi data-testid="cost-usd">{((Number(cost.total) / LAMPORTS_PER_SOL) * solUsd).toLocaleString(locale, { style: "currency", currency: "USD" })}</bdi></span>}
          </dd>
        </div>
      </dl>
      <p className="border-t border-border px-4 py-3 text-xs leading-relaxed text-fg-subtle">{network === "devnet" && `${t("testSol")} `}{t("note")}</p>
    </div>
  );
}
