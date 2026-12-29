import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { SettingsCenter } from "@/components/account/settings-center";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "settings" });
  return { title: t("title") };
}

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("settings");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("overview")} title={t("title")} description={t("description")} />
      <Suspense><SettingsCenter /></Suspense>
    </>
  );
}
