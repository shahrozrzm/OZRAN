import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { DeveloperSettings } from "@/components/developer/developer";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "developer" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("developer");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("settings")} title={t("title")} description={t("description")} />
      <RequireAuth><DeveloperSettings /></RequireAuth>
    </>
  );
}
