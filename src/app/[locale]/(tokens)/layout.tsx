import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { pickMessages, TOKEN_PAGE_NAMESPACES } from "@/i18n/client-messages";
import { SiteHeader } from "@/components/landing/site-header";
import { SiteFooter } from "@/components/landing/site-footer";

/** The public token pages: the site's header and footer, but far fewer texts for the browser, because there are many of these pages. */
export default async function TokenPagesLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <NextIntlClientProvider messages={pickMessages(await getMessages(), TOKEN_PAGE_NAMESPACES)}>
      <SiteHeader />
      <main id="main" className="pt-[env(safe-area-inset-top)]">{children}</main>
      <SiteFooter />
    </NextIntlClientProvider>
  );
}
