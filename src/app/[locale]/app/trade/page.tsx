import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { Skeleton } from "@/components/ui/misc";
import { TradeTerminal } from "@/components/trade/terminal";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "trade" });
  return { title: t("terminal.title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("trade");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("trading")} title={t("terminal.title")} description={t("terminal.desc")} docsHref="/docs/trading" docsLabel={n("documentation")} />
      {/* The same shape as the terminal, so nothing jumps when it appears. */}
      <Suspense fallback={<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)]"><Skeleton className="hidden h-[42rem] lg:block" /><Skeleton className="h-[24.5rem] sm:h-[22.5rem]" /></div>}><TradeTerminal /></Suspense>
    </>
  );
}
