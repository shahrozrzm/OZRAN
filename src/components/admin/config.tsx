"use client";
import { useTranslations } from "next-intl";
import { Check, Landmark, Minus, SlidersHorizontal, Unplug } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";

type Config = { environment: { app: "production" | "development"; network: "devnet" | "mainnet"; build: string | null }; flags: Record<string, boolean>; mainnetServices: Record<string, boolean>; services: Record<string, boolean>; paused: string[] };

/** Release flags and connected services, to read only: they change in the repository and with a deployment. */
export function AdminConfig() {
  const t = useTranslations("admin.config");
  const ops = useTranslations("admin.ops");
  const { data, error, refresh } = useApi<Config>("/api/admin/config");
  if (error && !data) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-96" />;
  const list = (values: Record<string, boolean>, on: string, off: string, group: "flag" | "mainnetService" | "service") => (
    <ul className="divide-y divide-border">
      {Object.entries(values).map(([k, v]) => (
        <li key={k} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm first:pt-0 last:pb-0" data-testid={`config-${k}`}>
          <span>{t(`${group}.${k}` as "flag.mainnet")}</span><Badge tone={v ? "positive" : "neutral"}>{v ? <Check /> : <Minus />} {v ? on : off}</Badge>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="grid grid-cols-1 gap-4" data-testid="admin-config">
      <Notice tone="neutral">{t("note")}</Notice>
      <Card><CardContent className="grid gap-4 text-sm sm:grid-cols-3">
        <div><p className="text-xs text-fg-subtle">{t("environment")}</p><p className="mt-1 font-medium">{t(`env.${data.environment.app}`)}</p></div>
        <div><p className="text-xs text-fg-subtle">{t("network")}</p><p className="mt-1 font-medium">{data.environment.network === "devnet" ? "Devnet" : "Mainnet"}</p></div>
        <div><p className="text-xs text-fg-subtle">{t("build")}</p><p className="mt-1 font-mono" dir="ltr">{data.environment.build ?? "—"}</p></div>
      </CardContent></Card>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><SlidersHorizontal className="size-4" /> {t("flags")}</CardTitle></CardHeader><CardContent>{list(data.flags, t("on"), t("off"), "flag")}</CardContent></Card>
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><Landmark className="size-4" /> {t("mainnetServices")}</CardTitle></CardHeader><CardContent>
          <p className="mb-3 text-sm text-fg-muted">{t("mainnetServicesNote")}</p>
          {list(data.mainnetServices, t("open"), t("closed"), "mainnetService")}
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><Unplug className="size-4" /> {t("services")}</CardTitle></CardHeader><CardContent>{list(data.services, t("set"), t("notSet"), "service")}</CardContent></Card>
      </div>
      <p className="text-sm text-fg-muted">{data.paused.length ? t("paused", { list: data.paused.map((s) => ops(`switch.${s}` as "switch.trading")).join(", ") }) : t("nonePaused")}</p>
    </div>
  );
}
