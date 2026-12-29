"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { motion } from "motion/react";
import { useRouter } from "@/i18n/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/misc";
import { ScanInput } from "@/components/scanner/scan-input";
import { useNetwork } from "@/components/providers/network-provider";

const EXAMPLES = [
  { symbol: "USDC", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  { symbol: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { symbol: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
];
/** The scoring rules, in the order they are applied (see src/lib/trust/score.ts). */
export const RULES = ["mintAuthority", "freezeAuthority", "extensions", "topHolders", "largestHolder", "creatorHolding", "liquidity", "liquidityDepth", "lpBurn", "ozranLp", "vestingLocks", "creatorHistory", "holderCount", "metadata", "age", "tradePattern"] as const;

export function TrustHome() {
  const t = useTranslations("trustScore");
  const router = useRouter();
  const { network: appNetwork } = useNetwork();
  const [network, setNetwork] = useState<"devnet" | "mainnet">(appNetwork === "devnet" ? "devnet" : "mainnet");
  const go = (mint: string, n = network) => router.push(`/app/trust/${mint}?network=${n}`);
  return (
    <div className="space-y-6">
      <ScanInput network={network} onNetwork={setNetwork} onScan={(a) => go(a)} placeholder={t("placeholder")} label={t("analyze")} />
      <Notice tone="signal" title={t("disclaimerTitle")}>{t("disclaimer")}</Notice>
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="grid grid-cols-1 gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card data-testid="trust-rules">
          <CardHeader><CardTitle>{t("rulesTitle")}</CardTitle><CardDescription>{t("rulesNote")}</CardDescription></CardHeader>
          <CardContent>
            <ul className="divide-y divide-border/60">
              {RULES.map((k) => (
                <li key={k} className="flex items-start gap-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1"><span className="block font-medium">{t(`factor.${k}.title`)}</span><span className="block text-xs leading-relaxed text-fg-muted">{t(`rule.${k}`)}</span></span>
                </li>
              ))}
            </ul>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(["lower", "moderate", "elevated", "high"] as const).map((c) => (
                <div key={c} className="rounded-xl border border-border px-3 py-2 text-xs"><p className="font-medium">{t(`class.${c}`)}</p><p className="tabular text-fg-subtle" dir="ltr">{t(`range.${c}`)}</p></div>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card className="self-start">
          <CardHeader><CardTitle>{t("tryTitle")}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {EXAMPLES.map((e) => (
              <button key={e.mint} type="button" onClick={() => go(e.mint, "mainnet")} className="flex w-full items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-start transition-colors hover:border-border-strong hover:bg-surface-2" data-testid={`trust-example-${e.symbol}`}>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-3 font-display text-[10px] font-semibold text-fg-muted">{e.symbol.slice(0, 2)}</span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{e.symbol}</span><span className="block truncate font-mono text-[11px] text-fg-subtle" dir="ltr">{e.mint}</span></span>
                <Badge>Mainnet</Badge>
              </button>
            ))}
            <p className="pt-2 text-xs leading-relaxed text-fg-subtle">{t("tryNote")}</p>
          </CardContent>
        </Card>
      </motion.div>
    </div>
  );
}
