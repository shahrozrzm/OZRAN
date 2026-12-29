import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { Flag, LifeBuoy, Mail, MessageCircle, ShieldAlert, Send } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/misc";
import { SOCIAL } from "@/lib/roadmap";
import { serverEnv } from "@/lib/env";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.contact" });
  return pageMetadata({ locale, path: "/contact", title: t("title"), shareTitle: t("title"), description: t("metaDescription") });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("site.contact");
  const { supportEmail, securityEmail, legalName, legalAddress, legalRegistration } = serverEnv();
  return (
    <div className="mx-auto max-w-4xl px-5 pb-16 pt-28">
      <h1 className="font-display text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] hyphens-auto">{t("title")}</h1>
      <p className="mt-3 text-lg text-fg-muted">{t("description")}</p>
      <div className="mt-10 grid gap-5 md:grid-cols-2">
        <Card className="p-6">
          <h2 className="font-display text-lg font-semibold">{t("community")}</h2>
          <div className="mt-4 grid gap-3">
            <a href={SOCIAL.x} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 text-fg-muted hover:text-accent"><MessageCircle className="size-4" />{t("x")}</a>
            <a href={SOCIAL.telegram} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 text-fg-muted hover:text-accent"><Send className="size-4" />{t("telegram")}</a>
          </div>
        </Card>
        <Card className="p-6">
          <h2 className="font-display text-lg font-semibold">{t("support")}</h2>
          <p className="mt-3 text-sm text-fg-muted">{t("supportBody")}</p>
          <p className="mt-4 text-sm"><Link href="/app/support" className="inline-flex items-center gap-2 font-medium text-accent hover:underline" data-testid="contact-ticket"><LifeBuoy className="size-4" />{t("openTicket")}</Link></p>
          {supportEmail && <p className="mt-3 flex items-center gap-2 text-sm"><Mail className="size-4 text-fg-subtle" /><a href={`mailto:${supportEmail}`} className="text-accent hover:underline">{supportEmail}</a></p>}
        </Card>
        <Card className="p-6 md:col-span-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><ShieldAlert className="size-5" />{t("security")}</h2>
          <p className="mt-3 text-sm text-fg-muted">{t("securityBody")}</p>
          {securityEmail && <p className="mt-3 text-sm"><a href={`mailto:${securityEmail}`} className="text-accent hover:underline">{securityEmail}</a></p>}
        </Card>
        <Card className="p-6 md:col-span-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Flag className="size-5" />{t("report")}</h2>
          <p className="mt-3 text-sm text-fg-muted">{t("reportBody")}</p>
        </Card>
        {legalName && <Card className="p-6 md:col-span-2">
          <h2 className="font-display text-lg font-semibold">{t("operator")}</h2>
          <address className="mt-3 whitespace-pre-line text-sm not-italic text-fg-muted">{[legalName, legalAddress, legalRegistration].filter(Boolean).join("\n")}</address>
        </Card>}
      </div>
      <Notice tone="warning" title={t("scam")} className="mt-6">{t("scamBody")}</Notice>
    </div>
  );
}
