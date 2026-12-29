import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { SOCIAL } from "@/lib/roadmap";

export function SiteFooter() {
  const t = useTranslations("landing");
  const n = useTranslations("nav");
  const cols: { title: string; links: { label: string; href: string; external?: boolean }[] }[] = [
    { title: t("footerProduct"), links: [
      { label: n("market"), href: "/app/market" }, { label: n("tokenChecks"), href: "/token" }, { label: n("tokenCreator"), href: "/app/create" }, { label: n("launchpad"), href: "/app/launchpad" },
      { label: n("trading"), href: "/app/trade" }, { label: n("vaults"), href: "/app/vaults" },
    ] },
    { title: t("footerResources"), links: [
      { label: n("documentation"), href: "/docs" }, { label: n("about"), href: "/about" }, { label: n("ozrn"), href: "/ozran" }, { label: n("community"), href: "/community" }, { label: n("roadmap"), href: "/roadmap" },
      { label: n("faq"), href: "/faq" }, { label: n("transparency"), href: "/transparency" }, { label: n("securityCenter"), href: "/security" }, { label: n("status"), href: "/status" }, { label: n("contact"), href: "/contact" },
    ] },
    { title: t("footerLegal"), links: [
      { label: n("terms"), href: "/legal/terms" }, { label: n("privacy"), href: "/legal/privacy" }, { label: n("risk"), href: "/legal/risk" },
      { label: n("launchpadTerms"), href: "/legal/launchpad" }, { label: n("acceptableUse"), href: "/legal/acceptable-use" }, { label: n("cookies"), href: "/legal/cookies" }, { label: n("fees"), href: "/fees" },
    ] },
    { title: t("footerCommunity"), links: [
      { label: "X — @THEOZRAN", href: SOCIAL.x, external: true }, { label: "Telegram", href: SOCIAL.telegram, external: true },
    ] },
  ];
  return (
    <footer className="border-t border-border bg-bg-elevated">
      <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
          <div>
            <Logo withTicker />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-fg-muted">{t("footerTagline")}</p>
            <p className="mt-3 text-sm italic text-fg-subtle">“{t("philosophy")}”</p>
          </div>
          {cols.map((c) => (
            <div key={c.title}>
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-fg-subtle">{c.title}</p>
              <ul className="mt-4 space-y-2.5">
                {c.links.map((l) => (
                  <li key={l.href}>
                    {l.external ? (
                      <a href={l.href} target="_blank" rel="noopener noreferrer" className="text-sm text-fg-muted hover:text-fg">{l.label}</a>
                    ) : (
                      <Link href={l.href} className="text-sm text-fg-muted hover:text-fg">{l.label}</Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-12 flex flex-col gap-2 border-t border-border pt-6 text-xs text-fg-subtle sm:flex-row sm:justify-between">
          <p>{t("rights", { year: new Date().getFullYear() })}</p>
          <p className="max-w-xl">{t("disclaimer")}</p>
        </div>
      </div>
    </footer>
  );
}
