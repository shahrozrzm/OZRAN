import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { ReceiptList } from "@/components/receipts/receipts";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "receipts" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("receipts");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("tokenCreator")} title={t("title")} description={t("description")} />
      <RequireAuth><ReceiptList /></RequireAuth>
    </>
  );
}
