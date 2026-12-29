/**
 * Security headers on every response. Used by next.config.ts (all Next.js responses) and by the Worker's fast routes
 * (src/lib/server/edge-fast.ts), so both send the same set. `production` drops dev-only allowances.
 */
export function securityHeaders(production: boolean): { key: string; value: string }[] {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
    // A page that opened OZRAN gets no handle on its window (it could swap the page behind a visitor's back). A window that
    // OZRAN opens, such as a wallet's, still works.
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    // CSP that cannot break wallet adapters or provider requests. Scripts may only come from this origin (no third-party or
    // data:/blob: script URLs). Inline scripts stay allowed because Next.js streams inline bootstrap scripts; a nonce-based
    // policy would force every page to render dynamically (see docs/SECURITY.md). Scripts in attributes (onerror=, onclick=)
    // are refused: React never writes them, and they are what injected HTML would use. Dev needs eval for React's tooling.
    { key: "Content-Security-Policy", value: `frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${production ? "" : " 'unsafe-eval'"}; script-src-attr 'none'` },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  ];
}

/**
 * Trusted Types in report-only mode (docs/CSP_PLAN.md, option A): nothing is blocked; the browser reports
 * string-to-HTML/script DOM sinks to /api/csp-report, shown in Admin → Errors. Production only (dev tooling uses eval).
 * Only for Chromium browsers: Safari sends every report as a request of its own, and on an iPhone those were half of all
 * requests of a visit (28 of 54, 2026-12-24). Both run the same code, so Chromium's reports cover it.
 */
export const REPORT_ONLY_HEADERS = [
  { key: "Reporting-Endpoints", value: 'csp="/api/csp-report"' },
  { key: "Content-Security-Policy-Report-Only", value: "require-trusted-types-for 'script'; report-uri /api/csp-report; report-to csp" },
];
export const REPORT_ONLY_FOR = [{ type: "header" as const, key: "user-agent", value: ".*(?:Chrome|Chromium)/.*" }];
