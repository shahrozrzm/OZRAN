import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { MarketExplorer } from "@/components/market/market-explorer";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "market" });
  return { title: t("title") };
}

export default async function MarketPage({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("market");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("marketScanner")} title={t("title")} description={t("description")} docsHref="/docs/scanner" docsLabel={n("documentation")} />
      <Suspense><MarketExplorer /></Suspense>
    </>
  );
}
