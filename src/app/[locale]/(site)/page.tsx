import { setRequestLocale } from "next-intl/server";
import { Hero } from "@/components/landing/hero";
import { Intro, Features, Showcases, Stats, RoadmapSection, FaqSection, Community, OzrnTeaser } from "@/components/landing/sections";
import { LiveNetwork, TrustStrip, VerifySection } from "@/components/landing/trust";
import { OZRN_MINT } from "@/lib/ozrn";
import { LAUNCHPAD_PROGRAM_ID } from "@/lib/launchpad/program";
import { getFee } from "@/lib/server/fees";
import { fromBaseUnits } from "@/lib/utils";
import { cached } from "@/lib/market/cache";

// The fee recipient comes from the live fee configuration, so the page is rendered per request.
export const dynamic = "force-dynamic";

export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const fee = await cached("landing:fee", 60_000, () => getFee("token_creation", "mainnet")).catch(() => null);
  const charged = fee?.configured && fee.lamports > 0n;
  return (
    <>
      <Hero />
      <TrustStrip />
      <Intro />
      <Features />
      <LiveNetwork />
      <Showcases />
      <VerifySection programId={LAUNCHPAD_PROGRAM_ID} treasury={charged ? fee!.treasury : null} feeSol={charged ? fromBaseUnits(fee!.lamports, 9) : null} />
      <Stats />
      <RoadmapSection />
      <FaqSection />
      <OzrnTeaser live={!!OZRN_MINT} />
      <Community />
    </>
  );
}
