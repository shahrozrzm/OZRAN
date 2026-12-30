import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/shell/page-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { VaultList } from "@/components/vaults/vault-list";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "vaults" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("vaults");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("overview")} title={t("title")} description={t("description")} docsHref="/docs/vaults" docsLabel={n("documentation")} />
      <RequireAuth><Suspense><VaultList /></Suspense></RequireAuth>
    </>
  );
}
