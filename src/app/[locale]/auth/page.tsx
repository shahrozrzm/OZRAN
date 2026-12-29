import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthScreen } from "@/components/auth/auth-screen";
import { publicEnv } from "@/lib/env";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "auth" });
  return { title: t("title"), robots: { index: false, follow: true } };
}

export default async function AuthPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ error?: string; next?: string }> }) {
  setRequestLocale((await params).locale);
  const sp = await searchParams;
  const googleEnabled = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) || publicEnv.googleEnabled;
  const t = await getTranslations("landing");
  return <AuthScreen error={sp.error} next={sp.next} googleEnabled={googleEnabled} tagline={t("philosophy")} />;
}
