import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { CopyTrade } from "@/components/trade/copy-trade";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "copyTrade" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("copyTrade");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("trading")} title={t("title")} description={t("desc")} docsHref="/docs/trading" docsLabel={n("documentation")} />
      <RequireAuth message={t("signInRequired")}><CopyTrade /></RequireAuth>
    </>
  );
}
