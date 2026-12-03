import { getTranslations, setRequestLocale } from "next-intl/server";
import { PlusCircle } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { MyTokens } from "@/components/tokens/my-tokens";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "tokens" });
  return { title: t("title") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const t = await getTranslations("tokens");
  const n = await getTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("tokenCreator")} title={t("title")} description={t("description")} actions={<Button asChild variant="metal"><Link href="/app/create"><PlusCircle /> {n("createToken")}</Link></Button>} />
      <RequireAuth><MyTokens /></RequireAuth>
    </>
  );
}
