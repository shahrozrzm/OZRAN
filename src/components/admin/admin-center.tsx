"use client";
import { useRouter, usePathname } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Activity, Ban, Bug, FileBarChart, KeyRound, Landmark, LayoutDashboard, LifeBuoy, Megaphone, Percent, Rocket, ScrollText, ShieldOff, Siren, Users } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState, Skeleton, TabsContent } from "@/components/ui/misc";
import { SideTabs } from "@/components/ui/side-tabs";
import { AdminOverview } from "./overview";
import { AdminUsers } from "./users";
import { AdminRoles } from "./roles";
import { AdminFees } from "./fees";
import { AdminRevenue } from "./revenue";
import { AdminProjects } from "./projects";
import { AdminReports } from "./reports";
import { AdminAudit } from "./audit";
import { AdminErrors } from "./errors";
import { AdminCopyBlocks } from "./copy-blocks";
import { AdminOps } from "./ops";
import { AdminSupport } from "./support";
import { AdminIncidents } from "./incidents";
import { AdminContent } from "./content";

const TABS = [
  { key: "overview", group: "main", icon: LayoutDashboard, perm: "admin.access", C: AdminOverview },
  { key: "users", group: "people", icon: Users, perm: "admin.users.view", C: AdminUsers },
  { key: "roles", group: "people", icon: KeyRound, perm: "admin.users.view", C: AdminRoles },
  { key: "projects", group: "content", icon: Rocket, perm: "admin.projects.view", C: AdminProjects },
  { key: "fees", group: "money", icon: Percent, perm: "admin.fees.view", C: AdminFees },
  { key: "revenue", group: "money", icon: Landmark, perm: "admin.reports.view", C: AdminRevenue },
  { key: "reports", group: "money", icon: FileBarChart, perm: "admin.reports.view", C: AdminReports },
  { key: "audit", group: "system", icon: ScrollText, perm: "admin.audit.view", C: AdminAudit },
  { key: "errors", group: "system", icon: Bug, perm: "admin.audit.view", C: AdminErrors },
  { key: "ops", group: "system", icon: Activity, perm: "admin.audit.view", C: AdminOps },
  { key: "content", group: "content", icon: Megaphone, perm: "admin.access", C: AdminContent },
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
  if (loading) return <Skeleton className="h-96" />;
  if (!user?.permissions.includes("admin.access")) return <EmptyState icon={<ShieldOff className="size-5" />} title={t("noAccess")} description={t("noAccessDesc")} />;
  const tabs = TABS.filter((x) => user.permissions.includes(x.perm));
  const current = tabs.find((x) => x.key === sp.get("tab"))?.key ?? "overview";
  return (
    <SideTabs value={current} onChange={(v) => router.replace(`${pathname}?tab=${v}`, { scroll: false })} label={t("sections")}
      groups={GROUPS.map((g) => ({ label: g === "main" ? undefined : t(`groups.${g}`), items: tabs.filter((x) => x.group === g).map((x) => ({ key: x.key, icon: x.icon, label: t(`tabs.${x.key}`) })) }))}>
      {tabs.map(({ key, C }) => <TabsContent key={key} value={key}>{current === key && <C permissions={user.permissions} />}</TabsContent>)}
    </SideTabs>
  );
}
