import { getTranslations } from "next-intl/server";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "notifications" });
  return { title: t("title") };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
