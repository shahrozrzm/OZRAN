"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight, Map as MapIcon, ShieldAlert } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { Announcements } from "@/components/community/announcements";
import { OfficialLinks } from "@/components/community/official-links";
import { useApi } from "@/lib/client/use-fetch";
import { pumpShown, type OzrnState } from "@/lib/ozrn";
import type { HubOptional, HubSettings } from "@/lib/token-hub";
import { cn } from "@/lib/utils";
import { HubSection } from "./section";
import { HubHero } from "./hero";
import { HubChart, HubLiquidity, HubStats, type HubMarket } from "./market";
import { HubLaunchChecks, HubTrade } from "./trade-box";
import { HubTokenInfo, HubTokenomics, HubUtility } from "./info";
import { HubActivity } from "./activity";
import { HubPlan, HubPump } from "./pump";

const SECTIONS = ["trade", "plan", "launch", "token", "activity", "utility", "updates", "links"] as const;

/**
 * The official $OZRN page. `mint` (NEXT_PUBLIC_OZRN_MINT) selects the mode: null = before launch, nothing is fetched
 * from the market or the chain and trading is locked; set = live data, with trading opened only by the server's checks.
 * Each section fails on its own, so a provider outage never takes the page down.
 */
export function OzranHub({ mint }: { mint: string | null }) {
  const t = useTranslations("ozrn");
  const market = useApi<HubMarket>(mint ? `/api/market/token/${mint}` : null, { refreshMs: 30_000 });
  const launch = useApi<OzrnState>(mint ? "/api/platform/ozrn" : null, { refreshMs: 60_000 });
  const pump = pumpShown(mint, launch.data?.pump);
  const plan = !mint || pump !== null;
  // Until the settings load, or if they cannot, every section is shown.
  const { data: settings } = useApi<HubSettings>("/api/platform/token-hub");
  const shown = (s: HubOptional) => !settings?.hidden.includes(s);
  return (
    <div className="mx-auto max-w-7xl px-5 pb-24 pt-24 sm:px-8 sm:pt-28">
      <HubHero mint={mint} pump={pump} open={!!mint && !!launch.data?.tradingOpen} progress={settings?.progress ?? null} />
      <SectionNav hidden={[...(settings?.hidden ?? []), ...(plan ? [] : ["plan"])]} />
      <div className="mt-8 grid grid-cols-1 gap-16">
        <HubSection id="trade" title={t("marketTitle")} intro={mint ? undefined : t("marketPre")}>
          <div className="grid grid-cols-1 gap-4">
            <HubStats mint={mint} feed={market} />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
              <HubChart mint={mint} feed={market} />
              <HubTrade mint={mint} state={launch.data} error={launch.error} onRetry={launch.refresh} />
            </div>
          </div>
        </HubSection>
        {plan && <HubSection id="plan" title={t(mint ? "pump.titleLive" : "plan.title")} intro={t(mint ? "pump.introLive" : "plan.intro")}>
          {mint ? <HubPump mint={mint} pump={pump} waiting={!launch.data && !launch.error} /> : <HubPlan />}
        </HubSection>}
        <HubSection id="launch" title={t("checksTitle")} intro={t("checksIntro")}
          aside={<Button variant="secondary" asChild><Link href="/roadmap#mainnet"><MapIcon /> {t("seeRoadmap")}</Link></Button>}>
          <HubLaunchChecks state={launch.data} />
        </HubSection>
        <div id="token" className="grid scroll-mt-36 grid-cols-1 gap-x-6 gap-y-16 lg:grid-cols-2">
          <HubSection id="info" title={t("infoTitle")}><HubTokenInfo mint={mint} state={launch.data} poolCreatedAt={market.data?.token.createdAt} /></HubSection>
          {shown("tokenomics") && <HubSection id="tokenomics" title={t("tokenomicsTitle")}><HubTokenomics live={!!mint} /></HubSection>}
        </div>
        {shown("activity") && <div id="activity" className="grid scroll-mt-36 grid-cols-1 gap-16">
          <HubSection id="trades" title={t("activityTitle")}><HubActivity mint={mint} /></HubSection>
          <HubSection id="liquidity" title={t("liquidityTitle")}><HubLiquidity mint={mint} feed={market} onCurve={pump?.complete === false} /></HubSection>
        </div>}
        {shown("utility") && <HubSection id="utility" title={t("utilityTitle")} intro={t("utilityIntro")}><HubUtility /></HubSection>}
        {shown("updates") && <HubSection id="updates" title={t("updatesTitle")} intro={t("updatesIntro")}
          aside={<Button variant="ghost" asChild><Link href="/community">{t("allNews")} <ArrowRight className="rtl:-scale-x-100" /></Link></Button>}>
          <Announcements topic="token" />
        </HubSection>}
        <HubSection id="links" title={t("linksTitle")} intro={t("linksIntro")}><OfficialLinks />
          <Notice className="mt-6" tone="warning" icon={<ShieldAlert />} title={t("safetyTitle")}>
            <ul className="mt-1 grid list-disc gap-1.5 ps-5">{(["fakes", "noPresale", "noDm", "risk"] as const).map((k) => <li key={k}>{t(`safety.${k}`)}</li>)}</ul>
          </Notice>
          <p className="mt-4 text-xs leading-relaxed text-fg-subtle">{t("disclaimer")}</p>
        </HubSection>
      </div>
    </div>
  );
}

function SectionNav({ hidden }: { hidden: readonly string[] }) {
  const t = useTranslations("ozrn");
  const [active, setActive] = useState<string>("");
  useEffect(() => {
    const seen = new Map<string, boolean>();
    const o = new IntersectionObserver((es) => {
      for (const e of es) seen.set(e.target.id, e.isIntersecting);
      setActive(SECTIONS.find((s) => seen.get(s)) ?? "");
    }, { rootMargin: "-25% 0px -65% 0px" });
    for (const s of SECTIONS) { const el = document.getElementById(s); if (el) o.observe(el); }
    return () => o.disconnect();
  }, []);
  return (
    <nav aria-label={t("sections")} className="glass sticky top-[calc(4rem+env(safe-area-inset-top))] z-20 -mx-5 mt-4 overflow-x-auto border-b border-border px-5 scrollbar-none sm:mx-0 sm:rounded-2xl sm:border sm:px-2">
      <ul className="flex min-w-max gap-1 py-1.5">
        {SECTIONS.filter((s) => !hidden.includes(s)).map((s) => (
          <li key={s}><a href={`#${s}`} aria-current={active === s ? "location" : undefined} className={cn("block rounded-xl px-3.5 py-2.5 text-sm transition-colors", active === s ? "bg-surface-2 font-medium text-fg" : "text-fg-muted hover:text-fg")}>{t(`nav.${s}`)}</a></li>
        ))}
      </ul>
    </nav>
  );
}
