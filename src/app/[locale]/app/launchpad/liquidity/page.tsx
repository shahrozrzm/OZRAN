import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";

import { LiquidityView } from "@/components/launchpad/liquidity-view";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "launchpad" });
  return { title: t("pages.liquidity.title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("launchpad");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("launchpad")} title={t("pages.liquidity.title")} description={t("pages.liquidity.description")} docsHref="/docs/launchpad" docsLabel={n("documentation")} />
      <LiquidityView />
    </>
  );
}
