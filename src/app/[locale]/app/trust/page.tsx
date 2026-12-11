import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { TrustHome } from "@/components/trust/trust-home";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "trustScore" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("trustScore");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("marketScanner")} title={t("title")} description={t("description")} />
      <TrustHome />
    </>
  );
}
