import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/page-meta";
import { StatusBoard } from "@/components/site/status-board";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.status" });
  return pageMetadata({ locale, path: "/status", title: t("title"), shareTitle: t("title"), description: t("description") });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("site.status");
  return (
    <div className="mx-auto max-w-3xl px-5 pb-16 pt-28">
      <h1 className="font-display text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] hyphens-auto">{t("title")}</h1>
      <p className="mt-3 text-lg text-fg-muted">{t("description")}</p>
      <StatusBoard />
    </div>
  );
}
