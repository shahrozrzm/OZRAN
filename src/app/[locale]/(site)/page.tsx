import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { CityHero } from "@/components/landing/city/city-hero";
import { Intro, Features, Showcases, Stats, RoadmapSection, FaqSection, Community, OzrnTeaser } from "@/components/landing/sections";
import { LiveNetwork, TrustStrip, VerifySection } from "@/components/landing/trust";
import { OZRN_MINT } from "@/lib/ozrn";
import { LAUNCHPAD_PROGRAM_ID } from "@/lib/launchpad/program";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return pageMetadata({ locale, path: "", shareTitle: t("title"), description: t("description") });
}

export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <>
      <CityHero />
      <TrustStrip />
      <Intro />
      <Features />
      <LiveNetwork />
      <Showcases />
      <VerifySection programId={LAUNCHPAD_PROGRAM_ID} />
      <Stats />
      <RoadmapSection />
      <FaqSection />
      <OzrnTeaser live={!!OZRN_MINT} />
      <Community />
    </>
  );
}
