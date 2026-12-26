"use client";
import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/misc";

/** Drawn in the browser; the text is never sent to an image service. Always dark on white, so a phone can read it. */
export function Qr({ text, label }: { text: string; label: string }) {
  const [cells, setCells] = useState<{ size: number; path: string } | null>(null);
  useEffect(() => {
    let live = true;
    void import("qrcode").then(({ create }) => {
      const { modules: m } = create(text, { errorCorrectionLevel: "M" });
      let path = "";
      for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(y, x)) path += `M${x} ${y}h1v1h-1z`;
      if (live) setCells({ size: m.size, path });
    }).catch(() => {});
    return () => { live = false; };
  }, [text]);
  if (!cells) return <Skeleton className="size-48" />;
  return <svg role="img" aria-label={label} viewBox={`-3 -3 ${cells.size + 6} ${cells.size + 6}`} className="size-48 rounded-xl bg-white" shapeRendering="crispEdges"><path d={cells.path} fill="#000" /></svg>;
}
