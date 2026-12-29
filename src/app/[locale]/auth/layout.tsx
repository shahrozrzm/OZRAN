import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { AUTH_NAMESPACES, pickMessages } from "@/i18n/client-messages";
import { AccountArea } from "@/components/providers/account-area";

export default async function AuthLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <NextIntlClientProvider messages={pickMessages(await getMessages(), AUTH_NAMESPACES)}><AccountArea>{children}</AccountArea></NextIntlClientProvider>;
}
