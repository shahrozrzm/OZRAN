import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { TxCenter } from "@/components/transactions/tx-center";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "txCenter" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("txCenter");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("overview")} title={t("title")} description={t("description")} />
      <RequireAuth><TxCenter /></RequireAuth>
    </>
  );
}
