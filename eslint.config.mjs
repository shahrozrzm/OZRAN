import next from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...next,
  ...nextTs,
  {
    rules: {
      // App Router project with no pages/ directory: this rule only flags plain <a> links to /api routes
      // (CSV downloads, OAuth redirects), which must not use client-side navigation.
      "@next/next/no-html-link-for-pages": "off",
    },
  },
  { ignores: ["src/generated/**", ".next/**", "node_modules/**", "playwright-report/**", "test-results/**", "target/**", "programs/**", ".open-next/**", ".wrangler/**", "qa-audit/**"] },
];
export default config;
