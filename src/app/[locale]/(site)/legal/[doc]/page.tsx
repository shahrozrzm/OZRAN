import { notFound } from "next/navigation";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { ProseDoc, sectionKeys } from "@/components/site/prose";

const DOCS = ["terms", "privacy", "risk", "launchpad", "acceptable-use", "cookies"] as const;
import { TERMS_VERSION } from "@/lib/legal";

const UPDATED = TERMS_VERSION;
export const generateStaticParams = () => DOCS.map((doc) => ({ doc }));

export async function generateMetadata({ params }: { params: Promise<{ locale: string; doc: string }> }) {
  const { locale, doc } = await params;
  if (!DOCS.includes(doc as (typeof DOCS)[number])) return {};
  const t = await getTranslations({ locale, namespace: `site.legal.${doc}` });
  return pageMetadata({ locale, path: `/legal/${doc}`, title: t("title"), shareTitle: t("title"), description: t("description") });
}

export default async function Page({ params }: { params: Promise<{ locale: string; doc: string }> }) {
  const { locale, doc } = await params;
  if (!DOCS.includes(doc as (typeof DOCS)[number])) notFound();
  setRequestLocale(locale);
  const m = await getMessages();
  const date = new Date(UPDATED).toLocaleDateString(locale, { dateStyle: "long" });
  // Translations are for convenience; the English text is the reference.
  const note = locale === "en" ? undefined : (await getTranslations("site"))("legalTranslationNote");
  return <ProseDoc ns={`site.legal.${doc}`} sections={sectionKeys(m, ["site", "legal", doc, "sections"])} legal updated={date} note={note} />;
}
