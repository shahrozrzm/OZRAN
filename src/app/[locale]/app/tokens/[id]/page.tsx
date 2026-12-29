import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { RequireAuth } from "@/components/auth/require-auth";
import { TokenManager } from "@/components/tokens/token-manager";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "tokens" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  // "/app/tokens/create" and "/app/tokens/new" are natural guesses for the creator; send them there.
  if (id === "create" || id === "new") redirect({ href: "/app/create", locale });
  return <RequireAuth standalone><TokenManager id={id} /></RequireAuth>;
}
