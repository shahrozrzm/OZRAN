import type { MetadataRoute } from "next";
import { publicEnv } from "@/lib/env";
import { locales } from "@/i18n/routing";

/** Public pages are indexable; the signed-in app, auth and API are not. */
export default function robots(): MetadataRoute.Robots {
  if (publicEnv.staging) return { rules: [{ userAgent: "*", disallow: "/" }] };
  const privatePaths = ["/api/", "/app", "/auth", ...locales.filter((l) => l !== "en").flatMap((l) => [`/${l}/app`, `/${l}/auth`])];
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: privatePaths }],
    sitemap: `${publicEnv.appUrl}/sitemap.xml`,
    host: publicEnv.appUrl,
  };
}
