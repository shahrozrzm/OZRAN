import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { VerifySale } from "@/components/launchpad/verify-sale";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "saleRoom" });
  return { title: t("pageTitle") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("saleRoom");
  return (
    <>
      <PageHeader eyebrow={t("eyebrow")} title={t("pageTitle")} description={t("pageDescription")} />
      <Suspense><VerifySale /></Suspense>
    </>
  );
}
