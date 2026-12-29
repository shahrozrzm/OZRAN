import { getTranslations, setRequestLocale } from "next-intl/server";
import { OverviewDashboard } from "@/components/overview/overview-dashboard";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "overview" });
  return { title: t("title") };
}

export default async function OverviewPage({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  return <OverviewDashboard />;
}
