import type { MetadataRoute } from "next";
import { publicEnv } from "@/lib/env";
import { locales } from "@/i18n/routing";
import { DOC_SLUGS } from "@/lib/docs";
import { TOKEN_CHECKS } from "@/lib/token-pages";

const LEGAL = ["terms", "privacy", "risk", "launchpad", "acceptable-use", "cookies"];
const PAGES = ["", "/about", "/ozran", "/community", "/security", "/transparency", "/docs", "/faq", "/fees", "/roadmap", "/contact", "/status", "/token", ...DOC_SLUGS.map((s) => `/docs/${s}`), ...LEGAL.map((d) => `/legal/${d}`)];
/** Token pages say when their token was checked. */
const CHECKED = new Map(TOKEN_CHECKS.map((c) => [`/token/${c.mint}`, new Date(c.checkedAt)]));

/** Every public page in every language, with hreflang alternates ("en" has no prefix). */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = publicEnv.appUrl.replace(/\/$/, "");
  const url = (l: string, p: string) => `${base}${l === "en" ? "" : `/${l}`}${p}` || base;
  return [...PAGES, ...CHECKED.keys()].flatMap((p) =>
    locales.map((l) => ({
      url: url(l, p) || `${base}/`,
      // Only where the date is known: "changed today" on every page after every deployment teaches crawlers to ignore it.
      ...(CHECKED.has(p) ? { lastModified: CHECKED.get(p) } : {}),
      changeFrequency: p === "" || p === "/status" ? ("daily" as const) : ("weekly" as const),
      priority: p === "" ? 1 : p.startsWith("/legal") ? 0.3 : CHECKED.has(p) ? 0.5 : 0.7,
      alternates: { languages: Object.fromEntries(locales.map((x) => [x, url(x, p) || `${base}/`])) },
    })),
  );
}
