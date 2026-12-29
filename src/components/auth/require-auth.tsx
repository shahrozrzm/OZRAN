"use client";
import { useTranslations } from "next-intl";
import { motion } from "motion/react";
import { Check, LogIn, ShieldCheck } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";

/**
 * Sign-in gate: says plainly what signing in is (a free message signature) and what it is not.
 * `standalone`: the page has no heading of its own, so the gate's title is the page heading.
 */
export function RequireAuth({ children, message, standalone }: { children: React.ReactNode; message?: string; standalone?: boolean }) {
  const { user, loading } = useAuth();
  const t = useTranslations("common");
  const pathname = usePathname();
  const Title = standalone ? "h1" : "h2";
  if (loading) return <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>;
  if (!user) {
    const points = t.raw("gate.points") as string[];
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="card relative overflow-hidden p-8 sm:p-12" data-testid="auth-gate">
        <div className="pointer-events-none absolute -end-24 -top-24 size-80 rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--accent)_16%,transparent),transparent_65%)]" />
        <div className="relative mx-auto flex max-w-lg flex-col items-center text-center">
          <span className="flex size-14 items-center justify-center rounded-2xl border border-border bg-surface-2 shadow-[0_0_40px_-8px_var(--accent)]"><LogIn className="size-6 text-accent" /></span>
          <Title className="mt-6 font-display text-2xl font-semibold tracking-tight">{message ?? t("signInRequired")}</Title>
          <p className="mt-3 text-sm leading-relaxed text-fg-muted">{t("gate.body")}</p>
          <ul className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-fg-muted">
            {points.map((p) => <li key={p} className="flex items-center gap-1.5"><Check className="size-3.5 text-positive" />{p}</li>)}
          </ul>
          <Button variant="metal" size="lg" className="mt-8" asChild><Link href={`/auth?next=${encodeURIComponent(pathname)}`}><LogIn /> {t("signIn")}</Link></Button>
          <p className="mt-6 flex items-center gap-1.5 text-[11px] text-fg-subtle"><ShieldCheck className="size-3.5" />{t("gate.never")}</p>
        </div>
      </motion.div>
    );
  }
  return <>{children}</>;
}
