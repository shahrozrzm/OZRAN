"use client";
import { useRouter, usePathname } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ShieldOff } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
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
  { key: "overview", perm: "admin.access", C: AdminOverview },
  { key: "users", perm: "admin.users.view", C: AdminUsers },
  { key: "roles", perm: "admin.users.view", C: AdminRoles },
  { key: "projects", perm: "admin.projects.view", C: AdminProjects },
  { key: "fees", perm: "admin.fees.view", C: AdminFees },
  { key: "revenue", perm: "admin.reports.view", C: AdminRevenue },
  { key: "reports", perm: "admin.reports.view", C: AdminReports },
  { key: "audit", perm: "admin.audit.view", C: AdminAudit },
  { key: "errors", perm: "admin.audit.view", C: AdminErrors },
  { key: "ops", perm: "admin.audit.view", C: AdminOps },
  { key: "content", perm: "admin.access", C: AdminContent },
  { key: "incidents", perm: "admin.access", C: AdminIncidents },
  { key: "support", perm: "admin.users.view", C: AdminSupport },
  { key: "copyBlocks", perm: "admin.settings.manage", C: AdminCopyBlocks },
] as const;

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
    <Tabs value={current} onValueChange={(v) => router.replace(`${pathname}?tab=${v}`, { scroll: false })}>
      <TabsList className="mb-5 flex-wrap">{tabs.map((x) => <TabsTrigger key={x.key} value={x.key}>{t(`tabs.${x.key}`)}</TabsTrigger>)}</TabsList>
      {tabs.map(({ key, C }) => <TabsContent key={key} value={key}>{current === key && <C permissions={user.permissions} />}</TabsContent>)}
    </Tabs>
  );
}
