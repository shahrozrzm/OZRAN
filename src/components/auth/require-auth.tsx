"use client";
import { useTranslations } from "next-intl";
import { LogIn } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { EmptyState, Skeleton } from "@/components/ui/misc";

export function RequireAuth({ children, message }: { children: React.ReactNode; message?: string }) {
  const { user, loading } = useAuth();
  const t = useTranslations("common");
  const pathname = usePathname();
  if (loading) return <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>;
  if (!user) {
    return (
      <EmptyState icon={<LogIn className="size-5" />} title={message ?? t("signInRequired")}
        action={<Button asChild><Link href={`/auth?next=${encodeURIComponent(pathname)}`}>{t("signIn")}</Link></Button>} />
    );
  }
  return <>{children}</>;
}
