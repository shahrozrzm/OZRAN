import { ArrowRight, ScanSearch } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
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
      {ORDER.map((kind) => {
        const list = TOKEN_CHECKS.filter((c) => kindOf(c.mint) === kind);
        return list.length > 0 && (
          <section key={kind} className="mt-12" aria-labelledby={`kind-${kind}`}>
            <h2 id={`kind-${kind}`} className="font-display text-2xl font-semibold">{t(`kinds.${kind}`)}</h2>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((c) => (
                <li key={c.mint}><Link href={`/token/${c.mint}`} prefetch={false} className="card group flex h-full items-center gap-3 px-4 py-3.5" data-testid="token-page-link">
                  <span className="min-w-0 flex-1"><bdi className="block truncate font-medium">{c.name}</bdi><bdi className="mt-0.5 block text-xs text-fg-muted">{c.symbol}</bdi></span>
                  <ArrowRight className="size-4 shrink-0 text-fg-subtle group-hover:text-fg rtl:-scale-x-100" aria-hidden />
                </Link></li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
