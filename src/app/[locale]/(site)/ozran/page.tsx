import { getTranslations, setRequestLocale } from "next-intl/server";
import { OzranHub } from "@/components/ozran/hub";
import { publicEnv } from "@/lib/env";
import { OZRN_MINT } from "@/lib/ozrn";
import { pageMetadata } from "@/lib/page-meta";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "ozrn" });
  return pageMetadata({ locale, path: "/ozran", title: t("metaTitle"), shareTitle: `${t("metaTitle")} · ${OZRN_MINT ? t("statusPublished") : t("statusPre")}`, description: t(OZRN_MINT ? "metaDescriptionLive" : "metaDescription"), image: "/og/ozran-token.png" });
}

/** The official OZRAN Token Hub. Static: the mode (before or after launch) is fixed at build time by NEXT_PUBLIC_OZRN_MINT. */
export default async function Page({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("ozrn");
  // A plain page description: no price, supply or offer, which search engines could show out of date.
  const jsonLd = { "@context": "https://schema.org", "@type": "WebPage", name: t("metaTitle"), description: t(OZRN_MINT ? "metaDescriptionLive" : "metaDescription"), url: `${publicEnv.appUrl}${locale === "en" ? "" : `/${locale}`}/ozran`, inLanguage: locale, isPartOf: { "@type": "WebSite", name: "OZRAN", url: publicEnv.appUrl } };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <OzranHub mint={OZRN_MINT} />
    </>
  );
}
