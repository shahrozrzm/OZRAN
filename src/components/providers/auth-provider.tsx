"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import bs58 from "bs58";
import { api } from "@/lib/client/api";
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

type Ctx = {
  user: SessionUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  /** Signs a one-time SIWS challenge with the connected wallet. Never a transaction. */
  signInWithWallet: (purpose?: "login" | "link") => Promise<void>;
  logout: () => Promise<void>;
};
const AuthContext = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const { publicKey, signMessage } = useWallet();
  const { network } = useNetwork();

  const refresh = useCallback(async () => {
    try {
      const d = await api<{ user: SessionUser | null }>("/api/auth/session", { cache: "no-store" });
      setUser(d.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial session fetch from the server (external system)
    void refresh();
  }, [refresh]);

  const signInWithWallet = useCallback(
    async (purpose: "login" | "link" = "login") => {
      if (!publicKey) throw new Error("WALLET_NOT_CONNECTED");
      if (!signMessage) throw new Error("WALLET_CANNOT_SIGN");
      const address = publicKey.toBase58();
      const challenge = await api<{ nonce: string; message: string }>("/api/auth/wallet/challenge", {
        method: "POST",
        json: { address, purpose, network },
      });
      const sig = await signMessage(new TextEncoder().encode(challenge.message));
      await api("/api/auth/wallet/verify", { method: "POST", json: { address, nonce: challenge.nonce, signature: bs58.encode(sig) } });
      await refresh();
    },
    [publicKey, signMessage, network, refresh],
  );

  const logout = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST", json: {} });
    setUser(null);
  }, []);

  return <AuthContext.Provider value={{ user, loading, refresh, signInWithWallet, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const c = useContext(AuthContext);
  if (!c) throw new Error("useAuth must be used inside AuthProvider");
  return c;
}
