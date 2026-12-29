import { getTranslations, setRequestLocale } from "next-intl/server";
import { TokenDetail } from "@/components/market/token-detail";
import { tokenCheck } from "@/lib/token-pages";

/** The page itself names every other token once its data is there. */
export async function generateMetadata({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  const t = await getTranslations({ locale, namespace: "market" });
  return { title: tokenCheck(id)?.name ?? t("title") };
}

export default async function TokenPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <TokenDetail id={decodeURIComponent(id)} />;
}
