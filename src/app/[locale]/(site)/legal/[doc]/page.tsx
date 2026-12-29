import { notFound } from "next/navigation";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { ProseDoc, sectionKeys } from "@/components/site/prose";
import { LEGAL_DOCS, LEGAL_UPDATED, type LegalDoc } from "@/lib/legal";

const isDoc = (doc: string): doc is LegalDoc => (LEGAL_DOCS as string[]).includes(doc);
export const generateStaticParams = () => LEGAL_DOCS.map((doc) => ({ doc }));

export async function generateMetadata({ params }: { params: Promise<{ locale: string; doc: string }> }) {
  const { locale, doc } = await params;
  if (!isDoc(doc)) return {};
  const t = await getTranslations({ locale, namespace: `site.legal.${doc}` });
  return pageMetadata({ locale, path: `/legal/${doc}`, title: t("title"), shareTitle: t("title"), description: t("description") });
}

export default async function Page({ params }: { params: Promise<{ locale: string; doc: string }> }) {
  const { locale, doc } = await params;
  if (!isDoc(doc)) notFound();
  setRequestLocale(locale);
  const m = await getMessages();
  const date = new Date(LEGAL_UPDATED[doc]).toLocaleDateString(locale, { dateStyle: "long" });
  // Translations are for convenience; the English text is the reference.
  const note = locale === "en" ? undefined : (await getTranslations("site"))("legalTranslationNote");
  return <ProseDoc ns={`site.legal.${doc}`} sections={sectionKeys(m, ["site", "legal", doc, "sections"])} legal updated={date} note={note} />;
}
