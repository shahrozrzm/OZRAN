import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { ArrowUpRight, FileCode2 } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { HelpSearch } from "@/components/site/help-search";
import { DOC_GROUPS, type DocGroup } from "@/lib/docs";
import { helpEntries } from "@/lib/server/help-entries";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.docs" });
  return pageMetadata({ locale, path: "/docs", title: t("title"), shareTitle: t("title"), description: t("description") });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("site.docs");
  const h = await getTranslations("help");
  return (
    <div className="mx-auto max-w-6xl px-5 pb-16 pt-28">
      <h1 className="font-display text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] hyphens-auto">{t("title")}</h1>
      <p className="mt-3 text-lg text-fg-muted">{t("description")}</p>
      <div className="mt-8 max-w-2xl"><HelpSearch entries={await helpEntries()} /></div>
      {(Object.keys(DOC_GROUPS) as DocGroup[]).map((g) => (
        <section key={g} aria-labelledby={`docs-${g}`} className="mt-10">
          <h2 id={`docs-${g}`} className="font-display text-xl font-semibold">{t(`groups.${g}`)}</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {DOC_GROUPS[g].map((s) => (
              <Link key={s} href={`/docs/${s}`} className="group">
                <Card className="h-full p-5 transition-colors group-hover:border-border-strong">
                  <h3 className="flex items-center justify-between font-display text-lg font-semibold">{t(`pages.${s}.title`)}<ArrowUpRight className="size-4 text-fg-subtle rtl:-scale-x-100" aria-hidden /></h3>
                  <p className="mt-2 text-sm text-fg-muted">{t(`pages.${s}.summary`)}</p>
                </Card>
              </Link>
            ))}
            {g === "developers" && (
              <a href="/api/openapi.json" className="group" target="_blank" rel="noreferrer">
                <Card className="h-full p-5 transition-colors group-hover:border-border-strong">
                  <h3 className="flex items-center gap-2 font-display text-lg font-semibold"><FileCode2 className="size-5" aria-hidden />{t("apiRef")}</h3>
                  <p className="mt-2 font-mono text-xs text-fg-muted">/api/openapi.json</p>
                </Card>
              </a>
            )}
          </div>
        </section>
      ))}
      <p className="mt-12 text-sm text-fg-muted">{h.rich("moreHelp", { faq: (c) => <Link href="/faq" className="text-accent underline-offset-2 hover:underline">{c}</Link>, support: (c) => <Link href="/app/support" className="text-accent underline-offset-2 hover:underline">{c}</Link> })}</p>
    </div>
  );
}
