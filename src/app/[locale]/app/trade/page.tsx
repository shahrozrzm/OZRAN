import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { Skeleton } from "@/components/ui/misc";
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
      {/* As tall as the form, so the cards below do not jump when it appears. */}
      <Suspense fallback={<Skeleton className="mx-auto h-[20.75rem] w-full max-w-lg sm:h-[18.75rem]" />}><SwapPanel /></Suspense>
      <TradeSafety />
    </>
  );
}
