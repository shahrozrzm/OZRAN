"use client";
import { useMemo } from "react";
import { useApi } from "@/lib/client/use-fetch";
import { applyChanges, ROADMAP, type RoadmapChange } from "@/lib/roadmap";

const KNOWN = new Set(ROADMAP.map((i) => i.key));

/** The roadmap with administrators' status changes. Until they load, or if they cannot, the version in the code is shown. */
export function useRoadmap() {
  const { data } = useApi<{ changes: RoadmapChange[] }>("/api/platform/roadmap");
  return useMemo(() => {
    const changes = (data?.changes ?? []).filter((c) => KNOWN.has(c.itemKey));
    return { items: applyChanges(changes), changes };
  }, [data]);
}
