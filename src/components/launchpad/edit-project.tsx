"use client";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { ProjectForm } from "./project-form";
import type { ProjectView } from "./types";

export function EditProject({ id }: { id: string }) {
  const t = useTranslations("launchpad");
  const { data, error, refresh } = useApi<{ project: ProjectView; isOwner: boolean }>(`/api/projects/${encodeURIComponent(id)}`);
  if (error) return <ErrorState error={error} message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-96" />;
  if (!data.isOwner) return <ErrorState message={t("ownerOnly")} />;
  return <ProjectForm key={data.project.updatedAt} project={data.project} />;
}
