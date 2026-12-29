import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";

import { DcaPanel } from "@/components/trade/dca-panel";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "trade" });
  return { title: t("dca.title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("trade");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("trading")} title={t("dca.title")} description={t("dca.desc")} docsHref="/docs/trading" docsLabel={n("documentation")} />
      <DcaPanel />
    </>
  );
}
