import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "errors" });
  return { title: t("notFoundTitle") };
}

/** Any unknown path inside a locale renders the localized 404 (with the site layout and providers). */
export default function CatchAll() {
  notFound();
}
