import { notFound } from "next/navigation";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { ProseDoc, sectionKeys } from "@/components/site/prose";

const DOCS = ["terms", "privacy", "risk", "launchpad", "acceptable-use", "cookies"] as const;
import { TERMS_VERSION } from "@/lib/legal";

const UPDATED = TERMS_VERSION;
const ENGLISH_ONLY = new Set(["fa", "ru"]);
export const generateStaticParams = () => DOCS.map((doc) => ({ doc }));

export async function generateMetadata({ params }: { params: Promise<{ locale: string; doc: string }> }) {
  const { locale, doc } = await params;
  if (!DOCS.includes(doc as (typeof DOCS)[number])) return {};
  const t = await getTranslations({ locale, namespace: `site.legal.${doc}` });
  return { title: t("title"), description: t("description") };
}

export default async function Page({ params }: { params: Promise<{ locale: string; doc: string }> }) {
  const { locale, doc } = await params;
  if (!DOCS.includes(doc as (typeof DOCS)[number])) notFound();
  setRequestLocale(locale);
  const m = await getMessages();
  const date = new Date(UPDATED).toLocaleDateString(locale, { dateStyle: "long" });
  const doc_ = <ProseDoc ns={`site.legal.${doc}`} sections={sectionKeys(m, ["site", "legal", doc, "sections"])} legal updated={date} />;
  if (!ENGLISH_ONLY.has(locale)) return doc_;
  // Legal texts are not yet translated for these locales: show the English text, marked as English and left-to-right.
  const t = await getTranslations("site");
  return (
    <>
      <p className="mx-auto mb-4 max-w-3xl rounded-xl border border-border bg-surface-2/60 px-4 py-3 text-sm text-fg-muted">{t("legalEnglishOnly")}</p>
      <div lang="en" dir="ltr">{doc_}</div>
    </>
  );
}
