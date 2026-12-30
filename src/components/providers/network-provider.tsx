"use client";
import { deviceStore } from "@/lib/client/device-store";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { publicEnv, type NetworkId } from "@/lib/env";

type Ctx = {
  network: NetworkId;
  /** Switch network. Mainnet requires the caller to have shown a confirmation (see NetworkSelector). */
  setNetwork: (n: NetworkId) => void;
  mainnetEnabled: boolean;
  /** False once it is known that this device never chose a network and only follows the default. */
  chosen: boolean;
  /** False until this device's choice has been read, just after the page opens. */
  known: boolean;
  rpcEndpoint: string;
};
const NetworkContext = createContext<Ctx | null>(null);
const KEY = "ozran.network";

export function NetworkProvider({ children }: { children: React.ReactNode }) {
  const [network, setNet] = useState<NetworkId>(publicEnv.defaultNetwork);
  const [chosen, setChosen] = useState(true);
  const [known, setKnown] = useState(false);

  useEffect(() => {
    const saved = deviceStore.getItem(KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount to avoid an SSR mismatch
    if (saved === "devnet" || (saved === "mainnet" && publicEnv.mainnetEnabled)) setNet(saved);
    else setChosen(false);
    setKnown(true);
  }, []);

  const setNetwork = useCallback((n: NetworkId) => {
    if (n === "mainnet" && !publicEnv.mainnetEnabled) return;
    setNet(n);
    setChosen(true);
    deviceStore.setItem(KEY, n);
    document.cookie = `ozran_network=${n}; path=/; max-age=31536000; samesite=lax`;
  }, []);

  const rpcEndpoint = useMemo(() => {
    const origin = typeof window === "undefined" ? publicEnv.appUrl : window.location.origin;
    return `${origin}/api/rpc/${network}`;
  }, [network]);

  return <NetworkContext.Provider value={{ network, setNetwork, mainnetEnabled: publicEnv.mainnetEnabled, chosen, known, rpcEndpoint }}>{children}</NetworkContext.Provider>;
}

export function useNetwork() {
  const c = useContext(NetworkContext);
  if (!c) throw new Error("useNetwork must be used inside NetworkProvider");
  return c;
}
