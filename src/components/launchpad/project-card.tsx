"use client";
import { useLocale, useTranslations } from "next-intl";
import { Rocket, Star } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/misc";
import { GlowCard, LiveDot } from "@/components/ui/live";
import { launchPhase } from "@/lib/launchpad/schema";
import { STATUS_TONE, type ProjectView } from "./types";

export function ProjectLogo({ p, size = 48 }: { p: Pick<ProjectView, "logoUrl" | "tokenSymbol">; size?: number }) {
  return p.logoUrl
    // eslint-disable-next-line @next/next/no-img-element -- user-supplied https or same-origin upload; next/image would need every remote host whitelisted
    ? <img src={p.logoUrl} alt="" width={size} height={size} className="shrink-0 rounded-xl border border-border object-cover" style={{ width: size, height: size }} />
    : <span className="grid shrink-0 place-items-center rounded-xl border border-border bg-surface-2 font-display text-sm font-semibold text-fg-muted" style={{ width: size, height: size }}>{p.tokenSymbol.slice(0, 3)}</span>;
}

export function PhaseBadge({ launch }: { launch: ProjectView["launches"][number] | undefined }) {
  const t = useTranslations("launchpad");
  if (!launch) return <Badge>{t("phase.none")}</Badge>;
  const ph = launchPhase(launch);
  return <Badge tone={ph === "upcoming" ? "signal" : ph === "window" ? "accent" : "neutral"}>{t(`phase.${ph}`)}</Badge>;
}

export function ProjectCard({ p, showStatus }: { p: ProjectView; showStatus?: boolean }) {
  const t = useTranslations("launchpad");
  const locale = useLocale();
  const l = p.launches[0];
  return (
    <Link href={`/app/launchpad/${p.slug}`} className="group block h-full">
      <GlowCard>
      <Card className="flex h-full flex-col p-5 transition-colors group-hover:border-border-strong">
        <div className="mb-4 flex items-start gap-3">
          <ProjectLogo p={p} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 truncate font-display text-lg font-semibold">{p.name}{p.featured && <Star className="size-3.5 fill-accent text-accent" aria-label={t("featured")} />}</p>
            <p className="text-xs text-fg-muted">{p.tokenName} · <bdi dir="ltr">${p.tokenSymbol}</bdi></p>
          </div>
        </div>
        <p className="line-clamp-3 flex-1 text-sm text-fg-muted">{p.description}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {showStatus && <Badge tone={STATUS_TONE[p.status]}>{t(`status.${p.status}`)}</Badge>}
          <PhaseBadge launch={l} />
          <Badge tone={p.network === "mainnet" ? "warning" : "neutral"}>{p.network === "mainnet" ? "Mainnet" : "Devnet"}</Badge>
        </div>
        {l?.saleProgramId && Number(l.hardCap) > 0 && (
          <div className="mt-4 grid gap-1.5" data-testid="card-progress">
            <div className="flex items-center justify-between text-[11px] text-fg-muted">
              <span className="flex items-center gap-1.5">{l.status === "LIVE" && <LiveDot />}{t("cardRaised")}</span>
              <span className="tabular">{Math.min(100, Math.round((Number(l.totalRaised) / Number(l.hardCap)) * 100))}%</span>
            </div>
            <Progress value={(Number(l.totalRaised) / Number(l.hardCap)) * 100} tone={l.status === "LIVE" ? "positive" : "metal"} />
          </div>
        )}
        {l && <p className="mt-3 flex items-center gap-1.5 text-xs text-fg-subtle"><Rocket className="size-3" />{t("plannedWindow", { start: new Date(l.startsAt).toLocaleDateString(locale), end: new Date(l.endsAt).toLocaleDateString(locale) })}</p>}
      </Card>
      </GlowCard>
    </Link>
  );
}
