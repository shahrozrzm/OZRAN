import type { MetadataRoute } from "next";
import { publicEnv } from "@/lib/env";
import { locales } from "@/i18n/routing";
import { DOC_SLUGS } from "@/lib/docs";

const LEGAL = ["terms", "privacy", "risk", "launchpad", "acceptable-use", "cookies"];
const PAGES = ["", "/about", "/ozran", "/community", "/security", "/transparency", "/docs", "/faq", "/fees", "/roadmap", "/contact", "/status", ...DOC_SLUGS.map((s) => `/docs/${s}`), ...LEGAL.map((d) => `/legal/${d}`)];

/** Every public page in every language, with hreflang alternates ("en" has no prefix). */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = publicEnv.appUrl.replace(/\/$/, "");
  const url = (l: string, p: string) => `${base}${l === "en" ? "" : `/${l}`}${p}` || base;
  const now = new Date();
  return PAGES.flatMap((p) =>
    locales.map((l) => ({
      url: url(l, p) || `${base}/`,
      lastModified: now,
      changeFrequency: p === "" || p === "/status" ? ("daily" as const) : ("weekly" as const),
      priority: p === "" ? 1 : p.startsWith("/legal") ? 0.3 : 0.7,
      alternates: { languages: Object.fromEntries(locales.map((x) => [x, url(x, p) || `${base}/`])) },
    })),
  );
}
