import { setRequestLocale } from "next-intl/server";
import { RequireAuth } from "@/components/auth/require-auth";
import { TokenManager } from "@/components/tokens/token-manager";

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <RequireAuth><TokenManager id={id} /></RequireAuth>;
}
