"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { motion, AnimatePresence } from "motion/react";
import { useWallet } from "@solana/wallet-adapter-react";
import { ShieldCheck, Wallet, Check, ArrowRight, KeyRound } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Logo, LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { WalletPicker, useWalletSignIn } from "@/components/shell/wallet-button";
import { LanguageSelector, ThemeSelector } from "@/components/shell/controls";
import { useAuth } from "@/components/providers/auth-provider";
import { sanitizeNext } from "@/lib/auth/redirect";
import { cn, formatNumber, shortAddress } from "@/lib/utils";

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.8-5.5 3.8-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.2 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z" />
    </svg>
  );
}

export function AuthScreen({ error, next, googleEnabled, tagline }: { error?: string; next?: string; googleEnabled: boolean; tagline: string }) {
  const t = useTranslations("auth");
  const tw = useTranslations("wallet");
  const locale = useLocale();
  const router = useRouter();
  const { user, loading } = useAuth();
  const { connected, publicKey } = useWallet();
  const [pickerOpen, setPickerOpen] = useState(false);
  const signIn = useWalletSignIn();
  const dest = sanitizeNext(next);
  const step = !connected ? 0 : user ? 2 : 1;

  useEffect(() => {
    if (user && !loading) {
      const id = setTimeout(() => router.replace(dest), 600);
      return () => clearTimeout(id);
    }
  }, [user, loading, router, dest]);

  const errKey = error && ["google_not_configured", "oauth_state", "oauth_failed", "email_unverified", "suspended", "session_required"].includes(error) ? error : error ? "generic" : null;

  return (
    <div className="grid min-h-dvh grid-cols-1 lg:grid-cols-[1.1fr_1fr]">
      {/* Cinematic side panel */}
      <aside className="relative hidden overflow-hidden border-e border-border bg-bg-elevated lg:block">
        <div className="absolute inset-0 grid-bg" />
        <motion.div className="absolute -start-40 top-1/4 size-[640px] rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--accent)_16%,transparent),transparent_60%)]" animate={{ x: [0, 40, 0], y: [0, -30, 0] }} transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }} />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Link href="/"><Logo withTicker /></Link>
          <div>
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 1 }}>
              <LogoMark className="mb-10 size-28 opacity-90" />
            </motion.div>
            <h2 className="max-w-md font-display text-4xl font-semibold leading-tight tracking-tight rtl:text-right" dir="ltr">BUILD. <span className="text-metal">LAUNCH.</span> ANALYZE. <span className="text-metal">MANAGE.</span></h2>
            <p className="mt-4 max-w-sm text-fg-muted">{tagline}</p>
          </div>
          <p className="flex items-center gap-2 text-sm text-fg-subtle"><KeyRound className="size-4" /> {t("securityNote")}</p>
        </div>
      </aside>

      <main className="flex flex-col">
        <div className="flex items-center justify-between p-5">
          <Link href="/" className="lg:invisible"><Logo /></Link>
          <div className="flex"><LanguageSelector /><ThemeSelector compact /></div>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 pb-16">
          <div className="ph-in w-full max-w-md">
            <h1 className="font-display text-3xl font-semibold tracking-tight">{t("title")}</h1>
            <p className="mt-2 text-fg-muted">{t("subtitle")}</p>

            {errKey && <Notice tone="negative" className="mt-6">{t(`errors.${errKey}`)}</Notice>}

            <AnimatePresence mode="wait" initial={false}>
              {user ? (
                <motion.div key="done" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="card mt-8 p-6 text-center">
                  <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-positive/15 text-positive"><Check /></span>
                  <p className="mt-4 font-medium">{t("alreadySignedIn")}</p>
                  <Button className="mt-5 w-full" asChild><Link href={dest}>{t("goToApp")} <ArrowRight className="rtl:rotate-180" /></Link></Button>
                </motion.div>
              ) : (
                <motion.div key="options" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-8 space-y-4">
                  {/* Option A — Google */}
                  {googleEnabled ? (
                    <Button variant="secondary" size="lg" className="w-full" asChild>
                      <a href={`/api/auth/google?next=${encodeURIComponent(dest)}`} data-testid="google-login"><GoogleIcon /> {t("google")}</a>
                    </Button>
                  ) : (
                    <Button variant="secondary" size="lg" className="w-full" disabled title={t("googleUnavailable")} data-testid="google-login">
                      <GoogleIcon /> {t("google")}
                    </Button>
                  )}
                  {!googleEnabled && <p className="-mt-2 text-center text-xs text-fg-subtle">{t("googleUnavailable")}</p>}

                  <div className="flex items-center gap-3 text-xs uppercase tracking-widest text-fg-subtle"><span className="h-px flex-1 bg-border" />{t("orWallet")}<span className="h-px flex-1 bg-border" /></div>

                  {/* Option B — Wallet */}
                  <div className="card p-5">
                    <ol className="mb-5 flex items-start gap-2 text-xs sm:items-center">
                      {[t("step1"), t("step2"), t("step3")].map((s, i) => (
                        <li key={s} className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center sm:flex-row sm:text-start">
                          <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border", i < step ? "border-accent bg-accent text-accent-fg" : i === step ? "border-accent text-accent" : "border-border text-fg-subtle")}>{i < step ? <Check className="size-3" /> : formatNumber(i + 1, locale)}</span>
                          <span className={cn("min-w-0 max-w-full break-words", i === step ? "text-fg" : "text-fg-subtle")}>{s}</span>
                        </li>
                      ))}
                    </ol>
                    {!connected ? (
                      <Button variant="metal" size="lg" className="w-full" onClick={() => setPickerOpen(true)} data-testid="auth-connect-wallet">
                        <Wallet /> {t("wallet")}
                      </Button>
                    ) : (
                      <div className="space-y-3">
                        <p className="text-sm text-fg-muted">{tw("signInDesc")}</p>
                        <p className="rounded-lg bg-surface-2 px-3 py-2 font-mono text-xs" dir="ltr">{shortAddress(publicKey!.toBase58(), 8, 8)}</p>
                        <Button variant="metal" size="lg" className="w-full" loading={signIn.busy} onClick={() => void signIn.run("login")}>
                          <ShieldCheck /> {signIn.busy ? tw("signing") : tw("signIn")}
                        </Button>
                        <button className="w-full text-center text-xs text-fg-subtle hover:text-fg" onClick={() => setPickerOpen(true)}>{tw("change")}</button>
                      </div>
                    )}
                    <p className="mt-3 text-center text-xs text-fg-subtle">{t("supported")}</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <p className="mt-8 text-center text-xs leading-relaxed text-fg-subtle">
              {t.rich("terms", {
                terms: (c) => <Link href="/legal/terms" className="underline hover:text-fg">{c}</Link>,
                risk: (c) => <Link href="/legal/risk" className="underline hover:text-fg">{c}</Link>,
              })}
            </p>
          </div>
        </div>
      </main>
      <WalletPicker open={pickerOpen} onOpenChange={setPickerOpen} />
    </div>
  );
}
