import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { ProseDoc, sectionKeys } from "@/components/site/prose";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "site.about" });
  return { title: t("title"), description: t("description") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const m = await getMessages();
  return <ProseDoc ns="site.about" sections={sectionKeys(m, ["site", "about", "sections"])} />;
}
