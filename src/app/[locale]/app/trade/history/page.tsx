import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { TradeHistory } from "@/components/trade/trade-history";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "trade" });
  return { title: t("historyTitle") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("trade");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("trading")} title={t("historyTitle")} description={t("historyDesc")} docsHref="/docs/trading" docsLabel={n("documentation")} />
      <RequireAuth><TradeHistory /></RequireAuth>
    </>
  );
}
