import { setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { RequireAuth } from "@/components/auth/require-auth";
import { TokenManager } from "@/components/tokens/token-manager";
import { SHELL_PARAM, SHELL_RESERVED } from "@/lib/page-shell";

/** Prerendered once per locale as a shell; see src/lib/page-shell.ts. */
export function generateStaticParams() {
  return [{ id: SHELL_PARAM }];
}

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  // "/app/tokens/create" and "/app/tokens/new" are natural guesses for the creator; send them there.
  if (SHELL_RESERVED["/app/tokens/"].includes(id)) redirect({ href: "/app/create", locale });
  return <RequireAuth><TokenManager id={id} /></RequireAuth>;
}
