import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { Skeleton } from "@/components/ui/misc";
import { LaunchpadNetworkGate } from "@/components/shell/network-notices";
import { CurveList } from "@/components/launchpad/curves/curve-list";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "curves" });
  return { title: t("pages.list.title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const p = await params;
  setRequestLocale(p.locale);
  const t = await getTranslations("curves");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("launchpad")} title={t("pages.list.title")} description={t("pages.list.description")} docsHref="/docs/launchpad" docsLabel={n("documentation")} />
      <Suspense fallback={<Skeleton className="h-96" />}><LaunchpadNetworkGate><CurveList /></LaunchpadNetworkGate></Suspense>
    </>
  );
}
