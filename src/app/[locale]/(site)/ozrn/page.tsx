import { getTranslations, setRequestLocale } from "next-intl/server";
import { OzrnPage } from "@/components/site/ozrn-page";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "ozrn" });
  return { title: t("metaTitle"), description: t("metaDescription") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  return <OzrnPage />;
}
