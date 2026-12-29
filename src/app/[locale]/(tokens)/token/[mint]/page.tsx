import { notFound } from "next/navigation";
import { AlertTriangle, BarChart3, HelpCircle, Info, ScanSearch, ShieldAlert, ShieldCheck } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { TelegramIcon } from "@/components/brand/social-links";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CopyButton, Notice } from "@/components/ui/misc";
import { Link } from "@/i18n/navigation";
import { isRtl } from "@/i18n/routing";
import { publicEnv } from "@/lib/env";
import { pageMetadata } from "@/lib/page-meta";
import { TOKEN_CHECKS, kindOf, tokenCheck } from "@/lib/token-pages";
import { cn, formatNumber, fromBaseUnits } from "@/lib/utils";

type Props = { params: Promise<{ locale: string; mint: string }> };

/** Only the listed tokens: any other address is a 404 and never makes the server scan something. */
export const dynamicParams = false;
export const generateStaticParams = () => TOKEN_CHECKS.map((c) => ({ mint: c.mint }));

const LEVEL = {
  ok: { icon: ShieldCheck, tone: "positive", text: "text-positive" },
  info: { icon: Info, tone: "signal", text: "text-signal" },
  caution: { icon: AlertTriangle, tone: "warning", text: "text-warning" },
  warning: { icon: ShieldAlert, tone: "negative", text: "text-negative" },
  unknown: { icon: HelpCircle, tone: "neutral", text: "text-fg-subtle" },
} as const;

/** "dogwifhat ($WIF)", but plain "Bonk" when name and symbol are the same word. */
const label = (c: { name: string; symbol: string }, locale: string) =>
  c.name.toLowerCase() === c.symbol.toLowerCase() ? c.name : locale === "zh" ? `${c.name}（${c.symbol}）` : `${c.name} (${c.symbol})`;
const dateOf = (iso: string, locale: string) => new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(iso));

export async function generateMetadata({ params }: Props) {
  const { locale, mint } = await params;
  const c = tokenCheck(mint);
  if (!c) return {};
  const t = await getTranslations({ locale, namespace: "site.tokenPages" });
  const v = { token: label(c, locale), name: c.name, symbol: c.symbol, date: dateOf(c.checkedAt, locale) };
  return pageMetadata({ locale, path: `/token/${mint}`, title: t("pageTitle", v), shareTitle: t("pageTitle", v), description: t("pageDescription", v), image: `/og/token/${mint}.jpg` });
}

/** One token: what the scanner read, when, and what it means. Facts only, never a verdict (see src/lib/token-pages.ts). */
export default async function Page({ params }: Props) {
  const { locale, mint } = await params;
  setRequestLocale(locale);
  const c = tokenCheck(mint);
  if (!c) notFound();
  const t = await getTranslations("site.tokenPages");
  const ts = await getTranslations("scanner.token");
  // The names are Latin and written by the token's makers: kept apart from right-to-left text around them.
  const own = (s: string) => (isRtl(locale) ? `\u2066${s}\u2069` : s);
  const v = { token: own(label(c, locale)), name: own(c.name), symbol: own(c.symbol) };
  const kind = kindOf(mint)!;
  const level = (key: string) => c.indicators.find((i) => i.key === key)?.level;
  const mintable = level("mintAuthority") === "warning";
  const freezable = level("freezeAuthority") === "warning";
  const shown = c.indicators.filter((i) => i.level !== "unknown" && ts.has(`ind.${i.key}.${i.level}`));
  const others = TOKEN_CHECKS.filter((x) => kindOf(x.mint) === kind);
  const at = others.findIndex((x) => x.mint === mint);
  const near = [...others.slice(at + 1), ...others.slice(0, at)].slice(0, 6);
  const live = `/app/scanner/token?address=${mint}&network=mainnet`;
  const answers = [
    { key: "safe", text: [t("a.safe")] },
    { key: "mint", text: [t(mintable ? "a.mintYes" : "a.mintNo"), ...(mintable && kind !== "token" ? [t(`why.${kind}`)] : [])] },
    { key: "freeze", text: [t(freezable ? "a.freezeYes" : "a.freezeNo"), ...(level("ext_permanentDelegate") === "warning" ? [t("a.delegate")] : [])] },
  ] as const;

  const root = `${publicEnv.appUrl}${locale === "en" ? "" : `/${locale}`}`;
  const jsonLd = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "OZRAN", item: root },
    { "@type": "ListItem", position: 2, name: t("title"), item: `${root}/token` },
    { "@type": "ListItem", position: 3, name: label(c, locale), item: `${root}/token/${mint}` },
  ] };
  return (
    <article className="mx-auto max-w-4xl px-5 pb-20 pt-28">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <Link href="/token" prefetch={false} className="text-sm text-fg-muted underline-offset-4 hover:text-fg hover:underline">{t("title")}</Link>
      <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-4xl">{t("h1", v)}</h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-fg-muted">{t("lead", v)}</p>
      <p className="mt-3 text-sm text-fg-muted"><time dateTime={c.checkedAt} data-testid="token-page-date">{t("checked", { date: dateOf(c.checkedAt, locale) })}</time></p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild><Link href={live} prefetch={false} data-testid="token-page-live"><ScanSearch aria-hidden />{t("again")}</Link></Button>
        <Button asChild variant="secondary"><Link href={`/app/market/${mint}`} prefetch={false}><BarChart3 aria-hidden />{t("market")}</Link></Button>
      </div>

      <section className="mt-12" aria-labelledby="facts">
        <h2 id="facts" className="font-display text-2xl font-semibold">{t("facts")}</h2>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {shown.map((i) => {
            const { icon: Icon, tone, text } = LEVEL[i.level];
            return (
              <li key={i.key} className="card flex gap-3 p-4" data-testid={`fact-${i.key}`}>
                <Icon className={cn("mt-0.5 size-4 shrink-0", text)} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-medium">{ts(`ind.${i.key}.title`)}</h3><Badge tone={tone}>{ts(`levels.${i.level}`)}</Badge></div>
                  <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{ts(`ind.${i.key}.${i.level}`, { value: typeof i.value === "number" ? formatNumber(i.value, locale) : "" })}</p>
                </div>
              </li>
            );
          })}
        </ul>
        <Card className="mt-3"><CardContent className="py-2">
          <dl className="divide-y divide-border text-sm">
            <div className="flex items-center justify-between gap-4 py-2.5"><dt className="text-fg-muted">{t("supply")}</dt><dd dir="ltr" className="tabular">{formatNumber(Number(fromBaseUnits(c.supply, c.decimals)), locale, { maxFrac: 0 })}</dd></div>
            <div className="flex items-center justify-between gap-4 py-2.5"><dt className="text-fg-muted">{t("decimals")}</dt><dd>{formatNumber(c.decimals, locale)}</dd></div>
            <div className="flex items-center justify-between gap-4 py-2.5"><dt className="text-fg-muted">{ts("program")}</dt><dd dir="ltr">{c.program === "TOKEN_2022" ? "Token-2022" : "SPL Token"}</dd></div>
          </dl>
        </CardContent></Card>
      </section>

      <div className="mt-12 grid gap-9">
        {answers.map(({ key, text }) => (
          <section key={key} aria-labelledby={`q-${key}`}>
            <h2 id={`q-${key}`} className="font-display text-xl font-semibold">{t(`q.${key}`, v)}</h2>
            {text.map((p) => <p key={p} className="mt-2.5 leading-relaxed text-fg-muted">{p}</p>)}
          </section>
        ))}
        <section aria-labelledby="q-real">
          <h2 id="q-real" className="font-display text-xl font-semibold">{t("q.real", v)}</h2>
          <p className="mt-2.5 leading-relaxed text-fg-muted">{t("a.real")}</p>
          <p className="mt-3 flex items-center gap-2 rounded-xl border border-border bg-surface-2/60 px-4 py-3"><code dir="ltr" className="min-w-0 flex-1 font-mono text-[13px] [overflow-wrap:anywhere]" data-testid="token-page-address">{mint}</code><CopyButton value={mint} label={t("address")} /></p>
        </section>
      </div>

      <Notice className="mt-12"><p>{ts("disclaimer")}</p><p className="mt-2">{t("note", v)}</p></Notice>
      <a href="/api/telegram/scan-bot" target="_blank" rel="noopener noreferrer nofollow" className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm text-fg-muted underline-offset-4 hover:text-fg hover:underline"><TelegramIcon className="size-4 shrink-0" />{ts("telegramBot")}</a>

      {near.length > 0 && (
        <nav className="mt-10" aria-labelledby="others">
          <h2 id="others" className="font-display text-xl font-semibold">{t("others")}</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {near.map((x) => <li key={x.mint}><Link href={`/token/${x.mint}`} prefetch={false} className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm text-fg-muted hover:text-fg"><bdi>{x.name}</bdi></Link></li>)}
            <li><Link href="/token" prefetch={false} className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-medium">{t("all")}</Link></li>
          </ul>
        </nav>
      )}
    </article>
  );
}
