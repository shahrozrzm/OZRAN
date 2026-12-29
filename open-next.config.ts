import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// Pages that Next prerenders at build time (marked ○/● in the build output: page shells, no user data) are served
// from the deployment's static assets instead of being rendered again on every request. That keeps each request far
// below the Worker CPU limit (error 1102 under load). Read-only: no ISR is used. Financial data is never cached at
// the edge; it is fetched by the browser from the API, which stays dynamic.
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
