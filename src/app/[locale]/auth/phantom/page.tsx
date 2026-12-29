import { getTranslations, setRequestLocale } from "next-intl/server";
import { PhantomReturn } from "@/components/auth/phantom-return";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "wallet.phantomReturn" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

// Rendered per request: the page only exists to read Phantom's one-time answer from the URL.
export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  return <PhantomReturn />;
}
