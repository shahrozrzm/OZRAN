/**
 * Page shells (Cloudflare CPU, BUG-002). Some pages under a dynamic segment render nothing from their parameter
 * on the server: they only hand it to a client component, which loads the data in the browser. Each of them is
 * prerendered once per locale with SHELL_PARAM as the parameter; the Worker serves that HTML for a real parameter
 * by replacing SHELL_PARAM (scripts/cf-pages-fastpath.mjs, src/lib/server/edge-fast.ts). Other parameters still
 * render on demand. A page may use this only while its server output depends on the parameter in no other way.
 */
export const SHELL_PARAM = "ozshellparam7q9";

/** Parameter values the Worker may put into a shell: plain letters, digits, "_" and "-" (safe in HTML, JSON and JS). */
export const SHELL_PARAM_VALUE = /^[A-Za-z0-9_-]{1,96}$/;

/**
 * Parameter values a shell page handles itself on the server (e.g. a redirect): never answered from the shell.
 * Keyed by the route without locale, up to the parameter.
 */
export const SHELL_RESERVED: Record<string, readonly string[]> = {
  "/app/tokens/": ["create", "new"],
};
