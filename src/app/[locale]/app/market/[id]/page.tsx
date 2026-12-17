import { setRequestLocale } from "next-intl/server";
import { TokenDetail } from "@/components/market/token-detail";
import { SHELL_PARAM } from "@/lib/page-shell";

/** Prerendered once per locale as a shell; see src/lib/page-shell.ts. */
export function generateStaticParams() {
  return [{ id: SHELL_PARAM }];
}

export default async function TokenPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <TokenDetail id={decodeURIComponent(id)} />;
}
