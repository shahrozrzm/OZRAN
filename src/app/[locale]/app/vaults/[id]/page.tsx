import { setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { RequireAuth } from "@/components/auth/require-auth";
import { VaultDetail } from "@/components/vaults/vault-detail";

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (id === "new" || id === "create") redirect({ href: "/app/vaults?new=1", locale });
  return <RequireAuth standalone><VaultDetail id={id} /></RequireAuth>;
}
