import { setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/landing/site-header";
import { SiteFooter } from "@/components/landing/site-footer";

export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <>
      <SiteHeader />
      <main id="main" className="pt-[env(safe-area-inset-top)]">{children}</main>
      <SiteFooter />
    </>
  );
}
