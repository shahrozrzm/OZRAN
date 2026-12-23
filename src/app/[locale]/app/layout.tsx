import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { appMessages } from "@/i18n/client-messages";
import { AppShell } from "@/components/shell/app-shell";
import { AccountArea } from "@/components/providers/account-area";

/** The signed-in app is personal: keep it out of search results. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AppLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <NextIntlClientProvider messages={appMessages(await getMessages())}>
      <AccountArea><AppShell>{children}</AppShell></AccountArea>
    </NextIntlClientProvider>
  );
}
