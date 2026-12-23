import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { SupportHome } from "@/components/support/support-home";
import { DOC_SLUGS } from "@/lib/docs";
import { helpEntries } from "@/lib/server/help-entries";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "support" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("support");
  const d = await getTranslations("site.docs");
  const guides = DOC_SLUGS.map((slug) => ({ slug, title: d(`pages.${slug}.title`), summary: d(`pages.${slug}.summary`) }));
  return (
    <>
      <PageHeader eyebrow={t("eyebrow")} title={t("title")} description={t("description")} />
      <Suspense><SupportHome entries={await helpEntries()} guides={guides} /></Suspense>
    </>
  );
}
