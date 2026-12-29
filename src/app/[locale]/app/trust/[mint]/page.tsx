import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { TrustReport } from "@/components/trust/trust-report";
import { isValidSolanaAddress } from "@/lib/auth/siws";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "trustScore" });
  return { title: t("reportTitle") };
}

export default async function Page({ params, searchParams }: { params: Promise<{ locale: string; mint: string }>; searchParams: Promise<{ network?: string }> }) {
  const { locale, mint } = await params;
  setRequestLocale(locale);
  if (!isValidSolanaAddress(mint)) notFound();
  const network = (await searchParams).network === "devnet" ? "devnet" : "mainnet";
  const t = await getTranslations("trustScore");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("trustScore")} title={t("reportTitle")} description={t("reportDescription")} />
      <TrustReport key={`${mint}:${network}`} mint={mint} network={network} />
    </>
  );
}
