// Edge middleware (locale routing). Kept as middleware.ts rather than Next 16 proxy.ts because proxy.ts runs on
// the Node runtime, which the Cloudflare Workers adapter does not support reliably.
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  // Everything except API routes, Next internals and files with an extension
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
