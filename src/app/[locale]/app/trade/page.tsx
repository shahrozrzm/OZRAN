import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";

import { SwapPanel } from "@/components/trade/swap-panel";
import { TradeSafety } from "@/components/trade/trade-safety";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "trade" });
  return { title: t("swapTitle") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("trade");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("trading")} title={t("swapTitle")} description={t("swapDesc")} docsHref="/docs/trading" docsLabel={n("documentation")} />
      <Suspense><SwapPanel /></Suspense>
      <TradeSafety />
    </>
  );
}
