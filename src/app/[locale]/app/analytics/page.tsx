import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { AnalyticsView } from "@/components/analytics/analytics-view";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "analytics" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("analytics");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("marketScanner")} title={t("title")} description={t("description")} />
      <AnalyticsView />
    </>
  );
}
