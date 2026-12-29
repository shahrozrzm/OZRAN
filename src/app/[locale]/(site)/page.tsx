import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { Hero } from "@/components/landing/hero";
import { Intro, Features, Showcases, Stats, RoadmapSection, FaqSection, Community, OzrnTeaser } from "@/components/landing/sections";
import { LiveNetwork, TrustStrip, VerifySection } from "@/components/landing/trust";
import { publicEnv } from "@/lib/env";
import { OZRN_MINT } from "@/lib/ozrn";
import { LAUNCHPAD_PROGRAM_ID } from "@/lib/launchpad/program";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    ...pageMetadata({ locale, path: "", shareTitle: t("title"), description: t("description") }),
    // Both prove who runs this site, to Google Search Console and to SideProjectors. Public by design: read from the page's <head>.
    verification: { google: "iPZLMmaUemWU348LPWJ11--BNSJfBiFWQWtVPSk0X6A" },
    other: { "sideprojectors-verification": "2bfab98144dbab9d5d6628eb8fb477c4" },
  };
}

export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <>
      {/* The name search engines show for this site. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "WebSite", name: "OZRAN", url: `${publicEnv.appUrl.replace(/\/$/, "")}/` }) }} />
      <Hero />
      <TrustStrip />
      <OzrnTeaser mint={OZRN_MINT} />
      <Intro />
      <Features />
      <LiveNetwork />
      <Showcases />
      <VerifySection programId={LAUNCHPAD_PROGRAM_ID} />
      <Stats />
      <RoadmapSection />
      <FaqSection />
      <Community />
    </>
  );
}
