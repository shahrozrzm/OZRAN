import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { MoreQuestions } from "@/components/community/announcements";
import { sectionKeys } from "@/components/site/prose";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "faq" });
  return pageMetadata({ locale, path: "/faq", title: t("title"), shareTitle: t("title"), description: t("metaDescription") });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("faq");
  const keys = sectionKeys(await getMessages(), ["faq", "items"]);
  return (
    <div className="mx-auto max-w-3xl px-5 pb-16 pt-28">
      <h1 className="font-display text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] hyphens-auto">{t("title")}</h1>
      <div className="scroll-reveal mt-10 divide-y divide-border rounded-2xl border border-border">
        {keys.map((k) => (
          <details key={k} className="group p-5 [&_summary::-webkit-details-marker]:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">{t(`items.${k}.q`)}<span className="text-fg-subtle transition-transform group-open:rotate-45" aria-hidden>+</span></summary>
            <p id={k} className="mt-3 scroll-mt-40 leading-relaxed text-fg-muted">{t(`items.${k}.a`)}</p>
          </details>
        ))}
      </div>
      <MoreQuestions />
    </div>
  );
}
