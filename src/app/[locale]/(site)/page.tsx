import { setRequestLocale } from "next-intl/server";
import { Hero } from "@/components/landing/hero";
import { Intro, Features, Showcases, Stats, RoadmapSection, FaqSection, Community, OzrnTeaser } from "@/components/landing/sections";
import { OZRN_MINT } from "@/lib/ozrn";

export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <>
      <Hero />
      <Intro />
      <Features />
      <Showcases />
      <Stats />
      <RoadmapSection />
      <FaqSection />
      <OzrnTeaser live={!!OZRN_MINT} />
      <Community />
    </>
  );
}
