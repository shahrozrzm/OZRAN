"use client";
import { useLocale, useTranslations } from "next-intl";
import { Check, Minus, ShieldQuestion } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { STATUS_TONE, type ProjectStatus } from "./types";

/** What a reviewer can tick when approving. Kept in step with the admin review route's checklist enum. */
export const REVIEW_CHECKLIST = ["identity", "website", "socials", "team", "tokenomics", "mintAuthority", "liquidityPlan", "vestingDisclosed"] as const;
export type ReviewChecklistKey = (typeof REVIEW_CHECKLIST)[number];

type ReviewItem = { from: ProjectStatus; to: ProjectStatus; at: string; checklist: Partial<Record<ReviewChecklistKey, boolean>> | null; note: string | null; byReviewer: boolean };
type Reviews = { status: ProjectStatus; reviewedAt: string | null; items: ReviewItem[] };

/** The checklist recorded with the decision that put the project in its current status, if any. */
export function currentChecklist(items: ReviewItem[], status: ProjectStatus) {
  for (let i = items.length - 1; i >= 0; i--) if (items[i].to === status) return items[i].checklist ?? null;
  return null;
}

/**
 * Public project-verification status and review history. A draft is shown as "Unreviewed". An approval is a listing
 * decision by OZRAN staff over what the project submitted; the card says plainly that it is not an audit.
 */
export function VerificationCard({ projectId }: { projectId: string }) {
  const t = useTranslations("launchpad.verification");
  const locale = useLocale();
  const { data, error, refresh } = useApi<Reviews>(`/api/projects/${encodeURIComponent(projectId)}/reviews`);
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-40" />;
  const checklist = data.status === "APPROVED" ? currentChecklist(data.items, data.status) : null;
  return (
    <Card data-testid="verification-card">
      <CardHeader className="flex-col gap-1">
        <CardTitle className="flex items-center gap-2"><ShieldQuestion className="size-4" /> {t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <div><Badge tone={STATUS_TONE[data.status]} data-testid="verification-status">{t(`label.${data.status}`)}</Badge></div>
        <p className="text-xs leading-relaxed text-fg-muted">{t(`explain.${data.status}`)}</p>
        <p className="rounded-lg border border-border bg-surface-2/50 p-2.5 text-[11px] leading-relaxed text-fg-subtle" data-testid="verification-disclaimer">{t("notAudit")}</p>
        {data.status === "APPROVED" && (
          <div>
            <p className="mb-1.5 text-xs font-medium">{t("checklistTitle")}</p>
            {checklist ? (
              <ul className="grid gap-1" data-testid="verification-checklist">
                {REVIEW_CHECKLIST.map((k) => (
                  <li key={k} className="flex items-center gap-2 text-xs">
                    {checklist[k] ? <Check className="size-3.5 text-positive" aria-hidden /> : <Minus className="size-3.5 text-fg-subtle" aria-hidden />}
                    <span className={checklist[k] ? "" : "text-fg-subtle"}>{t(`items.${k}`)}</span>
                    <span className="sr-only">{checklist[k] ? t("checked") : t("notChecked")}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-fg-subtle">{t("checklistNone")}</p>}
            <p className="mt-1.5 text-[11px] text-fg-subtle">{t("checklistMeaning")}</p>
          </div>
        )}
        <div>
          <p className="mb-1.5 text-xs font-medium">{t("historyTitle")}</p>
          {data.items.length ? (
            <ol className="grid gap-2" data-testid="verification-history">
              {data.items.slice().reverse().map((r, i) => (
                <li key={i} className="border-s-2 border-border ps-2.5 text-xs">
                  <p>{t("transition", { from: t(`label.${r.from}`), to: t(`label.${r.to}`) })}</p>
                  <p className="text-fg-subtle">{new Date(r.at).toLocaleString(locale)} · {r.byReviewer ? t("byReviewer") : t("byOwner")}</p>
                  {r.note && <p className="mt-0.5 text-fg-muted">{r.note}</p>}
                </li>
              ))}
            </ol>
          ) : <p className="text-xs text-fg-subtle">{t("historyEmpty")}</p>}
        </div>
      </CardContent>
    </Card>
  );
}
