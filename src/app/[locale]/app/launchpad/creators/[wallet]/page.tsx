import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { Skeleton } from "@/components/ui/misc";
import { CreatorProfile } from "@/components/launchpad/curves/creator-profile";
import { SHELL_PARAM } from "@/lib/page-shell";

/** Prerendered once per locale as a shell; see src/lib/page-shell.ts. */
export function generateStaticParams() {
  return [{ wallet: SHELL_PARAM }];
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "curves" });
  return { title: t("pages.creator.title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string; wallet: string }> }) {
  const p = await params;
  setRequestLocale(p.locale);
  const t = await getTranslations("curves");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("launchpad")} title={t("pages.creator.title")} description={t("pages.creator.description")} docsHref="/docs/launchpad" docsLabel={n("documentation")} />
      <Suspense fallback={<Skeleton className="h-96" />}><CreatorProfile wallet={p.wallet} /></Suspense>
    </>
  );
}
