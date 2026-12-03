import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Pages are rendered on demand; financial data is never cached at the edge.
export default defineCloudflareConfig({});
