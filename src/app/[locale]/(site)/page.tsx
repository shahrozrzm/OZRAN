import { setRequestLocale } from "next-intl/server";
import { Hero } from "@/components/landing/hero";
import { Intro, Features, Showcases, Stats, RoadmapSection, FaqSection, Community } from "@/components/landing/sections";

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
      <Community />
    </>
  );
}
