"use client";
import { useTranslations } from "next-intl";
import { ChevronRight } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { trailFor } from "./nav-config";

/** The way back up from a detail page (a token, a curve, a vault…). Pages that are in the menu themselves need none. */
export function Breadcrumbs() {
  const t = useTranslations("nav");
  const trail = trailFor(usePathname());
  if (!trail.length) return null;
  return (
    <nav aria-label={t("breadcrumbs")} className="mb-4 print:hidden" data-testid="breadcrumbs">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-fg-muted">
        {trail.map((i, n) => <li key={i.key} className="flex items-center gap-1">{n > 0 && <ChevronRight className="size-3.5 text-fg-subtle rtl:rotate-180" aria-hidden />}<Link href={i.href} className="inline-flex min-h-8 items-center hover:text-accent">{t(i.key as "overview")}</Link></li>)}
      </ol>
    </nav>
  );
}
