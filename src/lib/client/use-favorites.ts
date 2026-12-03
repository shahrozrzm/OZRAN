"use client";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { api } from "./api";
import { useAuth } from "@/components/providers/auth-provider";

type List = { id: string; name: string; items: { assetId: string }[] };

export function useFavorites() {
  const { user } = useAuth();
  const t = useTranslations("common");
  const [ids, setIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- favorites are loaded from the server for the signed-in user
    if (!user) return setIds(new Set());
    api<{ lists: List[] }>("/api/watchlists")
      .then((d) => setIds(new Set(d.lists.find((l) => l.name === "Favorites")?.items.map((i) => i.assetId) ?? [])))
      .catch(() => {});
  }, [user]);

  const toggle = useCallback(async (assetId: string) => {
    if (!user) return toast.info(t("signInRequired"));
    const has = ids.has(assetId);
    setIds((s) => { const n = new Set(s); if (has) n.delete(assetId); else n.add(assetId); return n; });
    try {
      if (has) await api(`/api/watchlists/favorites/items?assetId=${encodeURIComponent(assetId)}`, { method: "DELETE" });
      else await api(`/api/watchlists/favorites/items`, { method: "POST", json: { assetId } });
    } catch (e) {
      setIds((s) => { const n = new Set(s); if (has) n.add(assetId); else n.delete(assetId); return n; });
      toast.error((e as Error).message);
    }
  }, [ids, user, t]);

  return { favorites: ids, toggle };
}
