import { getTranslations, setRequestLocale } from "next-intl/server";
import { CheckCircle2, CircleDashed, Loader } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ROADMAP } from "@/lib/roadmap";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "roadmap" });
  return { title: t("title"), description: t("description") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("roadmap");
  const Icon = { done: CheckCircle2, inProgress: Loader, planned: CircleDashed };
  const tone = { done: "positive", inProgress: "signal", planned: "neutral" } as const;
  return (
    <div className="mx-auto max-w-3xl px-5 pb-16 pt-28">
      <h1 className="font-display text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] hyphens-auto">{t("title")}</h1>
      <p className="mt-3 text-lg text-fg-muted">{t("description")}</p>
      <ol className="relative mt-12 grid gap-8 border-s border-border ps-8">
        {ROADMAP.map((s) => {
          const I = Icon[s.status];
          return (
            <li key={s.key} className="relative">
              <span className="absolute -start-[45px] top-0.5 grid size-7 place-items-center rounded-full border border-border bg-bg"><I className="size-4 text-fg-muted" aria-hidden /></span>
              <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-lg font-semibold">{t(`stages.${s.key}.title`)}</h2><Badge tone={tone[s.status]}>{t(`status.${s.status}`)}</Badge><span className="text-xs text-fg-subtle">{s.period}</span></div>
              <p className="mt-2 text-fg-muted">{t(`stages.${s.key}.body`)}</p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
