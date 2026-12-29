"use client";
import { useRouter, usePathname } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Activity, Ban, Bug, Coins, FileBarChart, Fingerprint, Flag, Hexagon, KeyRound, Landmark, LayoutDashboard, LifeBuoy, Map as MapIcon, Megaphone, Percent, Radar, Rocket, ScrollText, ShieldOff, Siren, SlidersHorizontal, Users } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState, ErrorState, Skeleton, TabsContent } from "@/components/ui/misc";
import { SideTabs } from "@/components/ui/side-tabs";
import { AdminOverview } from "./overview";
import { AdminUsers } from "./users";
import { AdminRoles } from "./roles";
import { AdminFees } from "./fees";
import { AdminRevenue } from "./revenue";
import { AdminProjects } from "./projects";
import { AdminLaunches } from "./launches";
import { AdminReported } from "./reported";
import { AdminReports } from "./reports";
import { AdminAudit } from "./audit";
import { AdminErrors } from "./errors";
import { AdminCopyBlocks } from "./copy-blocks";
import { AdminOps } from "./ops";
import { AdminSupport } from "./support";
import { AdminIncidents } from "./incidents";
import { AdminContent } from "./content";
import { AdminRoadmap } from "./roadmap";
import { AdminTokenHub } from "./token-hub";
import { AdminConfig } from "./config";
import { AdminSignals } from "./signals";
import { AdminSecurity, SecondFactorGate, type SecondFactorState } from "./second-factor";
import { useApi } from "@/lib/client/use-fetch";

const TABS = [
  { key: "overview", group: "main", icon: LayoutDashboard, perm: "admin.access", C: AdminOverview },
  { key: "users", group: "people", icon: Users, perm: "admin.users.view", C: AdminUsers },
  { key: "roles", group: "people", icon: KeyRound, perm: "admin.users.view", C: AdminRoles },
  { key: "projects", group: "content", icon: Rocket, perm: "admin.projects.view", C: AdminProjects },
  { key: "launches", group: "content", icon: Coins, perm: "admin.projects.view", C: AdminLaunches },
  { key: "reported", group: "content", icon: Flag, perm: "admin.projects.view", C: AdminReported },
  { key: "fees", group: "money", icon: Percent, perm: "admin.fees.view", C: AdminFees },
  { key: "revenue", group: "money", icon: Landmark, perm: "admin.reports.view", C: AdminRevenue },
  { key: "reports", group: "money", icon: FileBarChart, perm: "admin.reports.view", C: AdminReports },
  { key: "audit", group: "system", icon: ScrollText, perm: "admin.audit.view", C: AdminAudit },
  { key: "errors", group: "system", icon: Bug, perm: "admin.audit.view", C: AdminErrors },
  { key: "ops", group: "system", icon: Activity, perm: "admin.audit.view", C: AdminOps },
  { key: "content", group: "content", icon: Megaphone, perm: "admin.access", C: AdminContent },
  { key: "roadmap", group: "content", icon: MapIcon, perm: "admin.access", C: AdminRoadmap },
  { key: "tokenHub", group: "content", icon: Hexagon, perm: "admin.access", C: AdminTokenHub },
  { key: "signals", group: "people", icon: Radar, perm: "admin.users.view", C: AdminSignals },
  { key: "security", group: "system", icon: Fingerprint, perm: "admin.access", C: AdminSecurity },
  { key: "config", group: "system", icon: SlidersHorizontal, perm: "admin.access", C: AdminConfig },
  { key: "incidents", group: "system", icon: Siren, perm: "admin.access", C: AdminIncidents },
  { key: "support", group: "people", icon: LifeBuoy, perm: "admin.users.view", C: AdminSupport },
  { key: "copyBlocks", group: "content", icon: Ban, perm: "admin.settings.manage", C: AdminCopyBlocks },
] as const;

const GROUPS = ["main", "people", "content", "money", "system"] as const;

/** Tabs are hidden without the matching permission; every API behind them enforces the same permission server-side. */
export function AdminCenter() {
  const t = useTranslations("admin");
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const isAdmin = !!user?.permissions.includes("admin.access");
  const factor = useApi<SecondFactorState>(isAdmin ? "/api/admin/second-factor" : null);
  if (loading) return <Skeleton className="h-96" />;
  if (!user || !isAdmin) return <EmptyState icon={<ShieldOff className="size-5" />} title={t("noAccess")} description={t("noAccessDesc")} />;
  // Nothing of the admin area is requested before this answer: without the code the server refuses it all anyway.
  if (!factor.data) return factor.error ? <ErrorState message={factor.error.message} onRetry={factor.refresh} /> : <Skeleton className="h-96" />;
  if (factor.data.enabled && !factor.data.verified) return <SecondFactorGate onPassed={factor.refresh} />;
  const tabs = TABS.filter((x) => user.permissions.includes(x.perm));
  const current = tabs.find((x) => x.key === sp.get("tab"))?.key ?? "overview";
  return (
    <SideTabs value={current} onChange={(v) => router.replace(`${pathname}?tab=${v}`, { scroll: false })} label={t("sections")}
      groups={GROUPS.map((g) => ({ label: g === "main" ? undefined : t(`groups.${g}`), items: tabs.filter((x) => x.group === g).map((x) => ({ key: x.key, icon: x.icon, label: t(`tabs.${x.key}`) })) }))}>
      {tabs.map(({ key, C }) => <TabsContent key={key} value={key}>{current === key && <C permissions={user.permissions} />}</TabsContent>)}
    </SideTabs>
  );
}
