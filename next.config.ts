import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { locales } from "./src/i18n/routing";
import { REPORT_ONLY_FOR, REPORT_ONLY_HEADERS, securityHeaders as securityHeadersFor } from "./src/lib/security-headers";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/** `npm run cf:build` sets this: use the Prisma client generated for Cloudflare Workers (see prisma/schema.prisma). */
const cloudflare = process.env.OZRAN_TARGET === "cloudflare";

const securityHeaders = securityHeadersFor(process.env.NODE_ENV === "production");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["@prisma/client", "pg"],
  // Keep build tracing to the app itself (the Rust program, its build output and other tooling are not part of the server).
  // Dev/build-only packages must never reach the server bundle: the Cloudflare build inlines every .wasm it finds,
  // and the Prisma CLI, pglite, Tailwind, Playwright and Wrangler alone push the Worker past its size limit.
  outputFileTracingExcludes: {
    "*": [
      "target/**", "programs/**", "vendor/**", ".open-next/**", ".wrangler/**", ".cache/**", "uploads/**", "tests/**", "scripts/**",
      "node_modules/prisma/**", "node_modules/@prisma/dev/**", "node_modules/@prisma/studio-core/**", "node_modules/@prisma/engines/**",
      "node_modules/@electric-sql/**", "node_modules/@tailwindcss/**", "node_modules/lightningcss*/**",
      "node_modules/playwright*/**", "node_modules/@playwright/**", "node_modules/miniflare/**", "node_modules/wrangler/**",
      "node_modules/@cloudflare/workerd-*/**", "node_modules/@next/swc-*/**", "node_modules/@swc/core*/**", "node_modules/@esbuild/**",
      "node_modules/@rolldown/**", "node_modules/litesvm*/**", "node_modules/hermes-compiler/**", "node_modules/@ast-grep/**",
    ],
  },
  ...(cloudflare ? { turbopack: { resolveAlias: { "@/generated/prisma/client": "./src/generated/prisma-workerd/client.ts" } } } : {}),
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
    ],
  },
  // The token page moved to /ozran. The old address is already on the official channels, so it keeps working.
  async redirects() {
    return [
      { source: "/ozrn", destination: "/ozran", permanent: true },
      { source: `/:locale(${locales.join("|")})/ozrn`, destination: "/:locale/ozran", permanent: true },
    ];
  },
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      ...(process.env.NODE_ENV === "production" ? [{ source: "/(.*)", has: REPORT_ONLY_FOR, headers: REPORT_ONLY_HEADERS }] : []),
      // Service worker must be re-checked on every visit so installed apps pick up new versions.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
      // User-uploaded images: nothing in them may load or run anything. Listed last so it overrides the site-wide CSP.
      { source: "/api/uploads/:name", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; sandbox" }] },
    ];
  },
};

export default withNextIntl(nextConfig);
