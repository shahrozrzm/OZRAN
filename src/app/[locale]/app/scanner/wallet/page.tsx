import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { WalletScanner } from "@/components/scanner/wallet-scanner";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "scanner.wallet" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("scanner.wallet");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("marketScanner")} title={t("title")} description={t("description")} docsHref="/docs/scanner" docsLabel={n("documentation")} />
      <Suspense><WalletScanner /></Suspense>
    </>
  );
}
