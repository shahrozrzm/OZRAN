import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { CreateWizard } from "@/components/tokens/create-wizard";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "creator" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("creator");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("tokenCreator")} title={t("title")} description={t("description")} docsHref="/docs/token-creator" docsLabel={n("documentation")} />
      <CreateWizard />
    </>
  );
}
