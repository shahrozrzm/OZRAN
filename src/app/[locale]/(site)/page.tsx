import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { Hero } from "@/components/landing/hero";
import { Intro, Features, Showcases, Stats, RoadmapSection, FaqSection, Community, OzrnTeaser } from "@/components/landing/sections";
import { LiveNetwork, TrustStrip, VerifySection } from "@/components/landing/trust";
import { OZRN_MINT } from "@/lib/ozrn";
import { LAUNCHPAD_PROGRAM_ID } from "@/lib/launchpad/program";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    ...pageMetadata({ locale, path: "", shareTitle: t("title"), description: t("description") }),
    // Proves to SideProjectors who runs this site. Public by design: it is read from the page's <head>.
    other: { "sideprojectors-verification": "2bfab98144dbab9d5d6628eb8fb477c4" },
  };
}

export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <>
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
