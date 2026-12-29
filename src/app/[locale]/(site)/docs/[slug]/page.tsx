import { notFound } from "next/navigation";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { Link } from "@/i18n/navigation";
import { ProseDoc, sectionKeys } from "@/components/site/prose";
import { DOC_GROUPS, DOC_SLUGS, type DocGroup, type DocSlug } from "@/lib/docs";

export const generateStaticParams = () => DOC_SLUGS.map((slug) => ({ slug }));

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!DOC_SLUGS.includes(slug as DocSlug)) return {};
  const t = await getTranslations({ locale, namespace: `site.docs.pages.${slug}` });
  return pageMetadata({ locale, path: `/docs/${slug}`, title: t("title"), shareTitle: t("title"), description: t("summary") });
}

export default async function Page({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!DOC_SLUGS.includes(slug as DocSlug)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("site.docs");
  const i = DOC_SLUGS.indexOf(slug as DocSlug);
  const prev = DOC_SLUGS[i - 1], next = DOC_SLUGS[i + 1];
  return (
    <>
      <div className="mx-auto max-w-6xl px-5 pt-24 text-sm"><Link href="/docs" className="text-fg-muted hover:text-fg"><span className="inline-block rtl:-scale-x-100">←</span> {t("title")}</Link></div>
      <DocBody slug={slug as DocSlug} />
      <nav className="mx-auto flex max-w-6xl justify-between gap-4 px-5 pb-16 text-sm">
        {prev ? <Link href={`/docs/${prev}`} className="text-fg-muted hover:text-accent"><span className="inline-block rtl:-scale-x-100">←</span> {t(`pages.${prev}.title`)}</Link> : <span />}
        {next && <Link href={`/docs/${next}`} className="text-fg-muted hover:text-accent">{t(`pages.${next}.title`)} <span className="inline-block rtl:-scale-x-100">→</span></Link>}
      </nav>
    </>
  );
}

async function DocBody({ slug }: { slug: DocSlug }) {
  const m = await getMessages();
  return <ProseDocWithSummary slug={slug} sections={sectionKeys(m, ["site", "docs", "pages", slug, "sections"])} />;
}

/** Docs pages use "summary" instead of "description"; map it for the shared renderer. */
async function ProseDocWithSummary({ slug, sections }: { slug: DocSlug; sections: string[] }) {
  const t = await getTranslations("site.docs");
  const sidebar = (
    <nav aria-label={t("title")} className="grid gap-4 text-sm" data-testid="docs-nav">
      {(Object.keys(DOC_GROUPS) as DocGroup[]).map((g) => (
        <div key={g} className="grid gap-0.5">
          <p className="mb-1 text-xs font-medium uppercase tracking-wider text-fg-subtle">{t(`groups.${g}`)}</p>
          {DOC_GROUPS[g].map((d) => <Link key={d} href={`/docs/${d}`} aria-current={d === slug ? "page" : undefined} className={d === slug ? "-mx-2 rounded-lg bg-surface-2 px-2 py-1.5 text-fg" : "-mx-2 rounded-lg px-2 py-1.5 text-fg-muted hover:text-fg"}>{t(`pages.${d}.title`)}</Link>)}
        </div>
      ))}
    </nav>
  );
  return <ProseDoc sidebar={sidebar} ns={`site.docs.pages.${slug}`} sections={sections} descriptionKey="summary" compact />;
}
