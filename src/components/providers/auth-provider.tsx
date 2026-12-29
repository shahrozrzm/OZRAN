"use client";
import { createContext, Fragment, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import bs58 from "bs58";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { signInInput } from "@/lib/auth/siws";
import { claimAppLink, clearAppLink, pendingAppLink } from "@/lib/client/app-link";
import { accountIsKnown, accountUnknown, isAccountChange, keepWallet, noteAccount, stopPush } from "@/lib/client/account-device";
import { useNetwork } from "./network-provider";

export type SessionUser = {
  id: string;
  email: string | null;
  username: string | null;
  status: string;
  createdAt: string;
  displayName: string | null;
  avatarUrl: string | null;
  bio: string | null;
  verified: boolean;
  wallets: { id: string; address: string; label: string | null; isDefault: boolean; createdAt: string }[];
  settings: Record<string, unknown> | null;
  permissions: string[];
  isAdmin: boolean;
};

/** Only says "ask for the session", for the wallet button of public pages, which loads no account code otherwise. */
const SIGNED_IN_KEY = "ozran.signedIn";
function rememberSignedIn(yes: boolean) {
  try { if (yes) localStorage.setItem(SIGNED_IN_KEY, "1"); else localStorage.removeItem(SIGNED_IN_KEY); } catch { /* storage blocked */ }
}

type Ctx = {
  user: SessionUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  /** Signs a one-time SIWS challenge with the connected wallet. Never a transaction. */
  signInWithWallet: (purpose?: "login" | "link") => Promise<void>;
  logout: () => Promise<void>;
};
const AuthContext = createContext<Ctx | null>(null);
const SESSION_RETRY_MS = [500, 2000];

/** Phantom's internal error (-32603 "Unexpected error"), as opposed to the user saying no. */
function walletFailed(e: unknown) {
  const x = e as { message?: string; error?: { code?: number; message?: string } };
  return x?.error?.code === -32603 || /unexpected error/i.test(`${x?.message ?? ""} ${x?.error?.message ?? ""}`);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  // Raised when an account is left: the page is drawn anew, so nothing of that account stays in it (BUG-063).
  const [epoch, setEpoch] = useState(0);
  const { publicKey, signMessage, signIn, disconnect } = useWallet();
  const { network } = useNetwork();

  // Only the newest question may answer: one sent before a sign-out would bring the person back (BUG-078).
  const asked = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++asked.current;
    // Only the server's answer says that someone is signed out. A lost request does not (BUG-030): try again, and if the
    // server stays out of reach, keep what is known.
    for (let tries = 0; ; tries++) {
      try {
        const d = await api<{ user: SessionUser | null }>("/api/auth/session", { cache: "no-store" });
        if (id !== asked.current) return;
        if (noteAccount(d.user?.id ?? null)) setEpoch((n) => n + 1);
        setUser(d.user);
        rememberSignedIn(!!d.user);
        break;
      } catch {
        if (id !== asked.current) return;
        if (tries === SESSION_RETRY_MS.length) { accountUnknown(); break; }
        await new Promise((r) => setTimeout(r, SESSION_RETRY_MS[tries]));
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial session fetch from the server (external system)
    void refresh();
  }, [refresh]);

  // Another tab signed in or out: this one follows, or it would act for one account while showing another.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (isAccountChange(e)) void refresh(); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [refresh]);

  // A wallet that another account connected in this browser is let go of. One the person picks themselves stays.
  const address = publicKey?.toBase58();
  useEffect(() => {
    if (loading || !address || !accountIsKnown()) return;
    if (!keepWallet(!!user?.wallets.some((w) => w.address === address))) void disconnect().catch(() => {});
  }, [loading, address, user, disconnect]);

  // The home-screen app comes back to the front after the sign-in was finished in Safari: collect it (BUG-039).
  const t = useTranslations("wallet");
  useEffect(() => {
    if (loading) return;
    if (user) return clearAppLink();
    let running = false, gone = false;
    const collect = async () => {
      if (running) return;
      running = true;
      for (let i = 0; i < 20 && !gone && document.visibilityState === "visible"; i++) {
        const secret = pendingAppLink();
        if (!secret) break;
        const r = await claimAppLink(secret).catch(() => null); // out of reach: ask again
        if (r && r.state !== "waiting") {
          clearAppLink();
          if (r.state === "ready") { await refresh(); toast.success(t("signedIn")); }
          else toast.error(t("appLinkFailed"), { duration: 12_000 });
          break;
        }
        await new Promise((done) => setTimeout(done, 1500));
      }
      running = false;
    };
    const onVisible = () => { if (document.visibilityState === "visible") void collect(); };
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    return () => { gone = true; document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("pageshow", onVisible); };
  }, [loading, user, refresh, t]);

  const signInWithWallet = useCallback(
    async (purpose: "login" | "link" = "login") => {
      if (!publicKey) throw new Error("WALLET_NOT_CONNECTED");
      if (!signMessage) throw new Error("WALLET_CANNOT_SIGN");
      const address = publicKey.toBase58();
      const challenge = await api<{ nonce: string; message: string }>("/api/auth/wallet/challenge", {
        method: "POST",
        json: { address, purpose, network },
      });
      const text = new TextEncoder().encode(challenge.message);
      const sig = await signMessage(text).catch(async (e: unknown) => {
        // The wallet failed inside itself (not a refusal): try its own sign-in request. Its answer counts only if it
        // signed exactly the server's text with the same account; the server checks the signature either way.
        const input = signIn && walletFailed(e) ? signInInput(challenge.message) : null;
        if (!input || !signIn) throw e;
        const out = await signIn(input);
        const same = out.account.address === address && out.signedMessage.length === text.length && out.signedMessage.every((b, i) => b === text[i]);
        if (!same) throw e;
        return out.signature;
      });
      await api("/api/auth/wallet/verify", { method: "POST", json: { address, nonce: challenge.nonce, signature: bs58.encode(sig) } });
      await refresh();
    },
    [publicKey, signMessage, signIn, network, refresh],
  );

  const logout = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST", json: {} });
    asked.current++;
    stopPush();
    if (noteAccount(null)) setEpoch((n) => n + 1);
    setUser(null);
    setLoading(false);
    rememberSignedIn(false);
  }, []);

  return <AuthContext.Provider value={{ user, loading, refresh, signInWithWallet, logout }}><Fragment key={epoch}>{children}</Fragment></AuthContext.Provider>;
}

export function useAuth() {
  const c = useContext(AuthContext);
  if (!c) throw new Error("useAuth must be used inside AuthProvider");
  return c;
}
