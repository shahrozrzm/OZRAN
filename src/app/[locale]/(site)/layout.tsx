import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { pickMessages, SITE_NAMESPACES } from "@/i18n/client-messages";
import { SiteHeader } from "@/components/landing/site-header";
import { SiteFooter } from "@/components/landing/site-footer";
import { PageTransition } from "@/components/motion/page-transition";

export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <NextIntlClientProvider messages={pickMessages(await getMessages(), SITE_NAMESPACES)}>
      <SiteHeader />
      <main id="main" className="pt-[env(safe-area-inset-top)]"><PageTransition>{children}</PageTransition></main>
      <SiteFooter />
    </NextIntlClientProvider>
  );
}
