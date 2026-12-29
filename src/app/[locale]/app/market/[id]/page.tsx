import { setRequestLocale } from "next-intl/server";
import { TokenDetail } from "@/components/market/token-detail";

export default async function TokenPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <TokenDetail id={decodeURIComponent(id)} />;
}
