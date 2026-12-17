import { setRequestLocale } from "next-intl/server";
import { RequireAuth } from "@/components/auth/require-auth";
import { VaultDetail } from "@/components/vaults/vault-detail";
import { SHELL_PARAM } from "@/lib/page-shell";

/** Prerendered once per locale as a shell; see src/lib/page-shell.ts. */
export function generateStaticParams() {
  return [{ id: SHELL_PARAM }];
}

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <RequireAuth><VaultDetail id={id} /></RequireAuth>;
}
