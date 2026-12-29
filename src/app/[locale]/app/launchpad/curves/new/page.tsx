import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { Skeleton } from "@/components/ui/misc";
import { LaunchpadNetworkGate } from "@/components/shell/network-notices";
import { CurveCreate } from "@/components/launchpad/curves/curve-create";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "curves" });
  return { title: t("pages.create.title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const p = await params;
  setRequestLocale(p.locale);
  const t = await getTranslations("curves");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("launchpad")} title={t("pages.create.title")} description={t("pages.create.description")} docsHref="/docs/launchpad" docsLabel={n("documentation")} />
      <Suspense fallback={<Skeleton className="h-96" />}><LaunchpadNetworkGate><CurveCreate /></LaunchpadNetworkGate></Suspense>
    </>
  );
}
