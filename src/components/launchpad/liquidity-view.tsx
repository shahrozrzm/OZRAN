"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Droplets, Search } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import type { MarketPair } from "@/lib/market/types";
import { PoolsCard } from "./project-detail";
import { useAuth } from "@/components/providers/auth-provider";

type MyToken = { id: string; mint: string; network: "devnet" | "mainnet"; symbol: string };

/** Read-only liquidity view: real DEX pools from DexScreener. OZRAN neither creates pools nor locks liquidity. */
export function LiquidityView() {
  const t = useTranslations("launchpad");
  const { user } = useAuth();
  // The "my tokens" shortcut needs an account; signed-out visitors can still look up any mint.
  const mine = useApi<{ tokens: MyToken[] }>(user ? "/api/tokens" : null);
  const [input, setInput] = useState("");
  const [mint, setMint] = useState<string | null>(null);
  const pools = useApi<{ pairs: MarketPair[]; pairsAvailable: boolean }>(mint ? `/api/market/token/${mint}` : null);
  const mainnetTokens = mine.data?.tokens.filter((x) => x.network === "mainnet") ?? [];
  const valid = isValidSolanaAddress(input.trim());
  return (
    <div className="grid gap-5">
      <Notice tone="neutral" title={t("liq.title")}>{t("liq.note")}</Notice>
      <Card>
        <CardContent className="flex flex-wrap gap-3 pt-5">
          <div className="relative min-w-64 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
            <Input aria-label={t("liq.mint")} placeholder={t("liq.mint")} className="ps-9 font-mono" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && valid && setMint(input.trim())} />
          </div>
          {!!mainnetTokens.length && (
            <Select aria-label={t("liq.myTokens")} className="w-48" value="" onChange={(e) => { if (e.target.value) { setInput(e.target.value); setMint(e.target.value); } }}>
              <option value="">{t("liq.myTokens")}</option>
              {mainnetTokens.map((x) => <option key={x.id} value={x.mint}>{x.symbol}</option>)}
            </Select>
          )}
          <Button variant="metal" disabled={!valid} onClick={() => setMint(input.trim())}>{t("liq.lookup")}</Button>
        </CardContent>
      </Card>
      {!mint ? <EmptyState icon={<Droplets className="size-5" />} title={t("liq.empty")} description={t("liq.emptyDesc")} /> :
        pools.error ? <ErrorState message={pools.error.message} onRetry={pools.refresh} /> :
        !pools.data ? <Skeleton className="h-48" /> :
        !pools.data.pairsAvailable ? <Notice tone="warning">{t("liq.providerDown")}</Notice> :
        <PoolsCard pairs={pools.data.pairs} network="mainnet" />}
    </div>
  );
}
