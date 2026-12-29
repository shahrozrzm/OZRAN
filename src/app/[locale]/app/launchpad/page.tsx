import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";

import { ProjectList } from "@/components/launchpad/project-list";
import { LaunchpadHowItWorks } from "@/components/launchpad/how-it-works";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "launchpad" });
  return { title: t("pages.browse.title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("launchpad");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("launchpad")} title={t("pages.browse.title")} description={t("pages.browse.description")} docsHref="/docs/launchpad" docsLabel={n("documentation")} />
      <ProjectList />
      <LaunchpadHowItWorks />
    </>
  );
}
