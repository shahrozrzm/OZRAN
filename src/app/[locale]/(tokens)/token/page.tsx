import { ScanSearch } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { TokenPageList } from "@/components/tokens/token-page-list";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { pageMetadata } from "@/lib/page-meta";
import { TOKEN_CHECKS, TOKEN_KINDS, kindOf } from "@/lib/token-pages";

type Props = { params: Promise<{ locale: string }> };
const ORDER = ["token", "stable", "bridged", "staked"] as const satisfies readonly (typeof TOKEN_KINDS)[number][];

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.tokenPages" });
  return pageMetadata({ locale, path: "/token", title: t("metaTitle"), shareTitle: t("metaTitle"), description: t("description") });
}

/** All tokens with a page of their own. */
export default async function Page({ params }: Props) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("site.tokenPages");
  return (
    <div className="mx-auto max-w-6xl px-5 pb-20 pt-28">
      <h1 className="font-display text-4xl font-semibold tracking-tight">{t("title")}</h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-fg-muted">{t("description")}</p>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-fg-muted">{t("intro")}</p>
      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button asChild><Link href="/app/scanner/token" prefetch={false}><ScanSearch aria-hidden />{t("anyCta")}</Link></Button>
        <p className="text-sm text-fg-muted">{t("any")}</p>
      </div>
      <TokenPageList
        groups={ORDER.map((kind) => ({ kind, title: t(`kinds.${kind}`), items: TOKEN_CHECKS.filter((c) => kindOf(c.mint) === kind).map(({ mint, name, symbol }) => ({ mint, name, symbol })) }))}
        texts={{ search: t("search"), none: t("none"), checkThis: t("checkThis") }}
      />
    </div>
  );
}
