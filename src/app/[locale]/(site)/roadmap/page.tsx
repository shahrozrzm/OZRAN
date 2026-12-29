import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { Info } from "lucide-react";
import { Announcements } from "@/components/community/announcements";
import { RoadmapBoard } from "@/components/roadmap/roadmap-board";
import { ROADMAP_REVIEWED } from "@/lib/roadmap";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "roadmap" });
  return pageMetadata({ locale, path: "/roadmap", title: t("title"), shareTitle: t("title"), description: t("description") });
}

/** Static: prerendered per locale with every item. Filtering happens on the client (see RoadmapBoard). */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("roadmap");
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${ROADMAP_REVIEWED}T00:00:00Z`));
  return (
    <div className="mx-auto max-w-6xl px-5 pb-16 pt-28">
      <h1 className="font-display text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] hyphens-auto">{t("title")}</h1>
      <p className="mt-3 max-w-3xl text-lg text-fg-muted">{t("description")}</p>
      <div className="mt-6 flex max-w-3xl gap-3 rounded-xl border border-border bg-surface p-4 text-sm text-fg-muted" data-testid="roadmap-honesty">
        <Info className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
        <div><p>{t("honesty")}</p><p className="mt-1 text-xs text-fg-subtle">{t("reviewed", { date })}</p></div>
      </div>
      <Announcements topic="roadmap" hideEmpty title={t("updatesTitle")} />
      <RoadmapBoard />
    </div>
  );
}
