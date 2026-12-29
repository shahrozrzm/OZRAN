"use client";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Loader2, ShieldCheck, Smartphone, TriangleAlert } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/components/providers/auth-provider";
import { deviceStore } from "@/lib/client/device-store";
import { api } from "@/lib/client/api";
import { sanitizeNext } from "@/lib/auth/redirect";
import { adoptAppRequest, clearPhantomLink, connectedAddress, newSignInRequest, openInPhantomHref, readReturn, rememberConnect, signMessageHref, startedByApp } from "@/lib/client/phantom-deeplink";
import { shortAddress } from "@/lib/utils";

const CHALLENGE_KEY = "ozran.phantomChallenge";
type Challenge = { nonce: string; message: string; address: string; at: number };

type State =
  | { s: "reading" }
  | { s: "connected"; address: string; href: string | null }
  | { s: "verifying" }
  /** Phantom could not do what was asked: `other` is its own sign-in request, if that was not what failed. */
  | { s: "wallet"; code: string; address: string | null; next: string; other: ReturnType<typeof newSignInRequest> }
  /** `app`: signed in for the home-screen app, which collects it when it is opened again. */
  | { s: "done"; app: boolean }
  | { s: "error"; reason: "expired" | "rejected" | "invalid" | "server"; message?: string };

/** Where Phantom sends the user back to (from a phone browser): finishes connect, then the sign-in signature. */
export function PhantomReturn() {
  const t = useTranslations("wallet.phantomReturn");
  const locale = useLocale();
  const router = useRouter();
  const { user, refresh } = useAuth();
  const [state, setState] = useState<State>({ s: "reading" });
  const started = useRef(false);
  const [forApp, setForApp] = useState(false);

  const newChallenge = async (address: string) => {
    const purpose = !startedByApp() && user && !user.wallets.some((w) => w.address === address) ? "link" : "login";
    const c = await api<{ nonce: string; message: string }>("/api/auth/wallet/challenge", { method: "POST", json: { address, purpose } });
    deviceStore.setItem(CHALLENGE_KEY, JSON.stringify({ ...c, address, at: Date.now() } satisfies Challenge));
    return c;
  };
  // Builds the sign link from a fresh challenge (challenges expire after 5 minutes, so it is renewed every 4).
  const prepareSign = async (address: string) => {
    const c = await newChallenge(address);
    setState({ s: "connected", address, href: signMessageHref(locale, c.message) });
  };

  const prepareOther = async (code: string, address: string, next: string) => {
    const c = await newChallenge(address);
    setState({ s: "wallet", code, address, next, other: newSignInRequest(locale, c.message) });
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const asked = params.get("step");
    const step = asked === "sign" || asked === "signin" ? asked : "connect";
    const hasAnswer = params.has("data") || params.has("errorCode");
    // Drop Phantom's parameters from the address bar so a reload does not replay them.
    window.history.replaceState(null, "", window.location.pathname);
    if (step === "connect") adoptAppRequest(params);
    const app = startedByApp();
     
    setForApp(!!app);

    void (async () => {
      if (!hasAnswer) {
        // Reloaded after connecting: continue with the sign step if the keys are still here.
        const address = connectedAddress();
        if (address) return prepareSign(address).catch(() => setState({ s: "error", reason: "server" }));
        return setState({ s: "error", reason: "expired" });
      }
      const r = readReturn(params, step);
      if (!r.ok && r.reason === "wallet") {
        const plain: State = { s: "wallet", code: r.code, address: r.address, next: r.next, other: null };
        return step === "sign" && r.address ? prepareOther(r.code, r.address, r.next).catch(() => setState(plain)) : setState(plain);
      }
      if (!r.ok) return setState({ s: "error", reason: r.reason, message: r.message });
      if (step === "connect") return prepareSign(r.address).catch(() => setState({ s: "error", reason: "server" }));
      setState({ s: "verifying" });
      try {
        const c = JSON.parse(deviceStore.getItem(CHALLENGE_KEY) ?? "null") as Challenge | null;
        if (!c || c.address !== r.address) return setState({ s: "error", reason: "expired" });
        await api("/api/auth/wallet/verify", { method: "POST", json: { address: r.address, nonce: c.nonce, signature: r.signature, ...(app ? { appLink: app } : {}) } });
        deviceStore.removeItem(CHALLENGE_KEY);
        clearPhantomLink();
        await refresh();
        setState({ s: "done", app: !!app });
        if (!app) setTimeout(() => router.replace(sanitizeNext(r.next)), 700);
      } catch (e) {
        setState({ s: "error", reason: "server", message: (e as Error).message });
      }
    })();
    // Runs once per visit: it consumes the one-time answer in the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const renew = state.s === "connected" ? () => prepareSign(state.address)
      : state.s === "wallet" && state.other && state.address ? () => prepareOther(state.code, state.address!, state.next) : null;
    if (!renew) return;
    const id = setInterval(() => void renew().catch(() => {}), 4 * 60 * 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.s, state.s === "connected" || state.s === "wallet" ? state.address : null]);

  const inside = (next: string, variant: "metal" | "secondary") => (
    <Button variant={variant} size="lg" className="w-full" asChild>
      <a href={openInPhantomHref(`${locale === "en" ? "" : `/${locale}`}/auth?next=${encodeURIComponent(sanitizeNext(next))}`)} data-testid="phantom-inside"><Smartphone /> {t("openInside")}</a>
    </Button>
  );

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-8 px-5 py-10">
      <Link href="/"><Logo /></Link>
      <div className="card w-full max-w-md p-6 text-center" data-testid="phantom-return">
        {(state.s === "reading" || state.s === "verifying") && (
          <div className="flex flex-col items-center gap-3 py-4">
            <Loader2 className="size-6 animate-spin text-accent" aria-hidden />
            <p className="text-fg-muted">{state.s === "reading" ? t("reading") : t("verifying")}</p>
          </div>
        )}
        {state.s === "connected" && (
          <div className="space-y-4">
            <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-positive/15 text-positive"><Check /></span>
            <h1 className="font-display text-xl font-semibold">{t("connected")}</h1>
            <p className="rounded-lg bg-surface-2 px-3 py-2 font-mono text-xs" dir="ltr">{shortAddress(state.address, 8, 8)}</p>
            <p className="text-sm text-fg-muted">{t(forApp ? "appStep2" : "step2")}</p>
            {forApp && <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-start text-xs text-fg-muted" data-testid="phantom-app-notice">{t("appNotice")}</p>}
            {state.href ? (
              <Button variant="metal" size="lg" className="w-full" asChild>
                <a href={state.href} data-testid="phantom-sign"><ShieldCheck /> {t("sign")}</a>
              </Button>
            ) : <Loader2 className="mx-auto size-5 animate-spin text-accent" aria-hidden />}
          </div>
        )}
        {state.s === "done" && (
          <div className="space-y-3 py-2">
            <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-positive/15 text-positive"><Check /></span>
            <h1 className="font-display text-xl font-semibold" data-testid="phantom-done">{t("done")}</h1>
            {state.app && (
              <>
                <p className="text-sm text-fg-muted" data-testid="phantom-back-to-app">{t("appDone")}</p>
                <Button variant="secondary" size="lg" className="w-full" asChild><Link href="/app">{t("appStay")}</Link></Button>
              </>
            )}
          </div>
        )}
        {state.s === "wallet" && (
          <div className="space-y-4">
            <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-warning/15 text-warning"><TriangleAlert /></span>
            <h1 className="text-sm" data-testid="phantom-wallet-error">{t("wallet", { code: `\u2066${state.code}\u2069` /* keeps "-32603" in order in Persian and Arabic */ })}</h1>
            {state.other && (
              <Button variant="metal" size="lg" className="w-full" asChild>
                <a href={state.other.href} onClick={() => rememberConnect(state.other!, state.next, state.address ?? undefined)} data-testid="phantom-signin"><ShieldCheck /> {t("tryOther")}</a>
              </Button>
            )}
            {inside(state.next, state.other ? "secondary" : "metal")}
            <p className="text-xs text-fg-muted">{t("insideHint")}</p>
            <Link href="/auth" className="inline-block text-xs text-fg-subtle underline hover:text-fg">{t("restart")}</Link>
          </div>
        )}
        {state.s === "error" && (
          <div className="space-y-4">
            <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-negative/15 text-negative"><TriangleAlert /></span>
            <h1 className="text-sm" data-testid="phantom-error">{t(state.reason)}</h1>
            <Button variant="secondary" size="lg" className="w-full" asChild><Link href="/auth">{t("restart")}</Link></Button>
            {state.reason !== "rejected" && <>{inside("/app", "secondary")}<p className="text-xs text-fg-muted">{t("insideHint")}</p></>}
          </div>
        )}
      </div>
    </div>
  );
}
