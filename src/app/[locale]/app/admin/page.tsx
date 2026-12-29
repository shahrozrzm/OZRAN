import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { AdminCenter } from "@/components/admin/admin-center";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "admin" });
  return { title: t("title"), robots: { index: false } };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("admin");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("settings")} title={t("title")} description={t("description")} />
      <RequireAuth><Suspense><AdminCenter /></Suspense></RequireAuth>
    </>
  );
}
