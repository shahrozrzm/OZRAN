import { getTranslations, setRequestLocale } from "next-intl/server";
import { SecurityCenter } from "@/components/security/security-center";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "securityCenter" });
  return { title: t("title"), description: t("description") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("securityCenter");
  return (
    <div className="mx-auto max-w-6xl px-5 pb-16 pt-28 sm:px-8">
      <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.2em] text-accent">{t("eyebrow")}</p>
      <h1 className="font-display text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] hyphens-auto">{t("title")}</h1>
      <p className="mt-3 max-w-3xl text-lg text-fg-muted">{t("description")}</p>
      <div className="mt-10"><SecurityCenter /></div>
    </div>
  );
}
