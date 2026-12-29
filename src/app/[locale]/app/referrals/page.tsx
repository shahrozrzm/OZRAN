import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { Referrals } from "@/components/developer/referrals";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "referrals" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("referrals");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("settings")} title={t("title")} description={t("description")} />
      <RequireAuth><Referrals /></RequireAuth>
    </>
  );
}
