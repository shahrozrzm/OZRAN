import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { ProseDoc, sectionKeys } from "@/components/site/prose";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.about" });
  return pageMetadata({ locale, path: "/about", title: t("title"), shareTitle: t("title"), description: t("metaDescription") });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const m = await getMessages();
  return <ProseDoc ns="site.about" sections={sectionKeys(m, ["site", "about", "sections"])} />;
}
