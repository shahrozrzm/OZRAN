"use client";
import { useTranslations } from "next-intl";
import { FolderKanban, Plus } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { ProjectCard } from "./project-card";
import type { ProjectView } from "./types";

export function MyProjects() {
  const t = useTranslations("launchpad");
  const { data, error, loading, refresh } = useApi<{ items: ProjectView[] }>("/api/projects/mine");
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (loading && !data) return <Skeleton className="h-56" />;
  return (
    <>
      <div className="mb-4 flex justify-end"><Button asChild variant="metal"><Link href="/app/launchpad/new"><Plus /> {t("submit")}</Link></Button></div>
      {!data?.items.length ? <EmptyState icon={<FolderKanban className="size-5" />} title={t("noProjects")} description={t("noProjectsDesc")} /> :
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.items.map((p) => <ProjectCard key={p.id} p={p} showStatus />)}</div>}
    </>
  );
}
