import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/** `npm run cf:build` sets this: use the Prisma client generated for Cloudflare Workers (see prisma/schema.prisma). */
const cloudflare = process.env.OZRAN_TARGET === "cloudflare";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // CSP that cannot break wallet adapters or provider requests. Scripts may only come from this origin (no third-party or
  // data:/blob: script URLs). Inline scripts stay allowed because Next.js streams inline bootstrap scripts; a nonce-based
  // policy would force every page to render dynamically (see docs/SECURITY.md). Dev needs eval for React's tooling.
  { key: "Content-Security-Policy", value: `frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"}` },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  // Trusted Types in report-only mode (docs/CSP_PLAN.md, option A): nothing is blocked yet; browsers that support it
  // report string-to-HTML/script DOM sinks to /api/csp-report, shown in Admin → Errors. Production only (dev tooling uses eval).
  ...(process.env.NODE_ENV === "production" ? [
    { key: "Reporting-Endpoints", value: 'csp="/api/csp-report"' },
    { key: "Content-Security-Policy-Report-Only", value: "require-trusted-types-for 'script'; report-uri /api/csp-report; report-to csp" },
  ] : []),
];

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
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      // Service worker must be re-checked on every visit so installed apps pick up new versions.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
      // User-uploaded images: nothing in them may load or run anything. Listed last so it overrides the site-wide CSP.
      { source: "/api/uploads/:name", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; sandbox" }] },
    ];
  },
};

export default withNextIntl(nextConfig);
