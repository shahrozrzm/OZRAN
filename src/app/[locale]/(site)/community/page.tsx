import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, Hexagon, LifeBuoy, Map as MapIcon, ShieldAlert, Vote } from "lucide-react";
import { Announcements } from "@/components/community/announcements";
import { OfficialLinks } from "@/components/community/official-links";
import { Notice } from "@/components/ui/misc";
import { Link } from "@/i18n/navigation";
import { pageMetadata } from "@/lib/page-meta";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "official" });
  return pageMetadata({ locale, path: "/community", title: t("metaTitle"), shareTitle: t("metaTitle"), description: t("metaDescription") });
}

const JOIN = [
  { key: "polls", href: "/app/governance", icon: Vote },
  { key: "roadmap", href: "/roadmap", icon: MapIcon },
  { key: "support", href: "/app/support", icon: LifeBuoy },
  { key: "ozrn", href: "/ozran", icon: Hexagon },
] as const;

export default async function Page({ params }: Props) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("official");
  const o = await getTranslations("ozrn");
  return (
    <div className="mx-auto max-w-6xl px-5 pb-20 pt-28">
      <h1 className="max-w-3xl font-display text-4xl font-semibold tracking-tight sm:text-5xl">{t("title")}</h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-fg-muted">{t("intro")}</p>
      <section className="mt-12" aria-labelledby="channels"><h2 id="channels" className="mb-5 font-display text-2xl font-semibold">{t("linksTitle")}</h2><OfficialLinks />
        <Notice className="mt-5" tone="warning" icon={<ShieldAlert />} title={o("safetyTitle")}>{o("safety.noDm")}</Notice>
      </section>
      <section className="mt-16" aria-labelledby="news"><h2 id="news" className="font-display text-2xl font-semibold">{t("newsTitle")}</h2><p className="mb-5 mt-2 text-fg-muted">{t("newsIntro")}</p><Announcements limit={20} /></section>
      <section className="mt-16" aria-labelledby="join"><h2 id="join" className="mb-5 font-display text-2xl font-semibold">{t("joinTitle")}</h2>
        <ul className="grid gap-4 sm:grid-cols-2">
          {JOIN.map(({ key, href, icon: Icon }) => (
            <li key={key}><Link href={href} className="card group flex h-full gap-4 p-5">
              <Icon className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
              <span className="flex-1"><span className="block font-display font-semibold">{t(`join.${key}.h`)}</span><span className="mt-1.5 block text-sm leading-relaxed text-fg-muted">{t(`join.${key}.body`)}</span></span>
              <ArrowRight className="mt-0.5 size-4 shrink-0 text-fg-subtle group-hover:text-fg rtl:-scale-x-100" aria-hidden />
            </Link></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
