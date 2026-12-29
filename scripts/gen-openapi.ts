/**
 * Generates the OpenAPI 3.1 document from the route files themselves: paths, methods, path params,
 * and the auth each handler enforces (public / session / admin permission). Summaries come from SUMMARIES.
 * Run: npx tsx scripts/gen-openapi.ts  (a unit test fails if the committed spec is stale)
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const API = path.join(ROOT, "src/app/api");
const OUT = path.join(ROOT, "src/openapi/openapi.json");

const SUMMARIES: Record<string, string> = {
  "GET /launchpad/unlocks": "Unlock schedules of launchpad sales, read from the on-chain sale accounts",
  "POST /portfolio/risk": "Value-weighted Trust Score risk of your portfolio positions",
  "GET /governance": "Community polls with live tallies (wallet-based, non-binding)",
  "GET /governance/{id}/vote": "The exact message to sign for a vote", "POST /governance/{id}/vote": "Cast a vote signed by one of your linked wallets",
  "POST /admin/governance": "Create a community poll", "PATCH /admin/governance": "Close a community poll early",
  "GET /support/tickets": "Your support tickets", "POST /support/tickets": "Open a support ticket (messages with a seed phrase or private key are refused)",
  "GET /support/tickets/{id}": "A support ticket and its messages (owner or support staff)",
  "POST /support/tickets/{id}": "Reply to a support ticket (staff may add internal notes)",
  "PATCH /support/tickets/{id}": "Close or reopen a ticket (owner); set status or priority (staff)",
  "GET /admin/support": "Support queue by status",
  "POST /admin/refunds": "Record a fee refund that was sent from a fee wallet: amount, sender and time are read from that transaction",
  "DELETE /admin/refunds": "Take back a wrong refund entry (its content stays in the audit log)",
  "GET /admin/expenses": "Expense ledger for a period (JSON or CSV); voided rows included and marked",
  "POST /admin/expenses": "Record an operating expense in its own currency (USD or SOL)",
  "PATCH /admin/expenses/{id}": "Void an expense with a reason (rows are never deleted)",
  "GET /admin/reconcile": "Fee reconciliation: re-read recent fee receipts from the chain and report discrepancies (read-only)",
  "GET /launchpad/passport": "Integrity Passport of any OZRAN sale, computed from the chain, with a SHA-256 fingerprint of the facts",
  "GET /launchpad/activity": "Recent on-chain activity of an OZRAN sale (contributions, refunds, claims)",
  "GET /launchpad/sales": "Every OZRAN sale on the network with its passport grade (read from the chain)",
  "GET /admin/alerts": "Operations alerts (monitoring) with status filter and notification channel status",
  "PATCH /admin/alerts/{id}": "Acknowledge, resolve or reopen an operations alert",
  "POST /admin/alerts/test": "Send a test notification to the configured Telegram/email channels",
  "GET /admin/emergency": "Emergency switch state", "PUT /admin/emergency": "Turn an emergency switch on or off (reason required to turn on)",
  "GET /admin/audit/verify": "Verify the audit log hash chain",
  "GET /platform/emergency": "Which actions are temporarily paused by the operators",
  "POST /cron/monitor": "Run the monitoring checks (cron only)",
  "POST /cron/curves": "Index bonding curves and run permissionless migrations (cron only)",
  "GET /launchpad/curves": "Bonding curves ranked by a published criterion (trending, new, graduating, graduated, traders); sponsored placements are returned separately and labelled",
  "GET /launchpad/curves/{address}": "One bonding curve: live on-chain state, indexed row, migration history, locks and the approved project if any",
  "GET /launchpad/curves/{address}/trades": "Indexed trades of a bonding curve (from on-chain events)",
  "GET /launchpad/curves/{address}/analytics": "Volume, traders, candles, holder concentration and first-block buyers of a curve (cached)",
  "POST /launchpad/curves/{address}/sync": "Index a confirmed transaction signature of this curve",
  "POST /launchpad/curves/{address}/migrate": "Record a user-sent migration transaction after reading it from the chain",
  "GET /launchpad/creators/{wallet}": "Creator history from indexed on-chain data (no numeric score)",
  "GET /launchpad/locks": "OZRAN token and LP locks by mint, wallet or address (read from the chain)",
  "GET /launchpad/liquidity": "Liquidity verification for a mint: Raydium CPMM pools, burned LP, LP held by OZRAN curve locks",
  "GET /launchpad/curve-config": "Public bonding-curve settings: availability, program, platform fee and migration target",
  "GET /projects/{id}/reviews": "Public review history of a project (notes only for the owner and moderators)",
  "GET /auth/session": "Current session and user", "POST /auth/wallet/challenge": "Create a sign-in message (nonce) for a wallet",
  "POST /auth/wallet/verify": "Verify a signed sign-in message and start a session (or link a wallet)", "POST /auth/app-link": "Collect, in the iPhone home-screen app, a wallet sign-in that was finished in Safari",
  "POST /auth/logout": "End the current session",
  "GET /auth/google": "Start Google sign-in", "GET /auth/google/callback": "Google OAuth callback",
  "GET /market/tokens": "List tokens by category with sorting and filters", "GET /market/token/{id}": "Token market data and pairs",
  "GET /market/mint/{mint}": "A Mainnet token's standard, supply, decimals, authorities and metadata, read from the chain",
  "GET /market/trades/{mint}": "Latest trades of a Mainnet token in its largest pool",
  "GET /market/chart/{id}": "OHLC candles for a supported timeframe", "GET /market/search": "Search tokens", "GET /market/trending": "Trending tokens",
  "GET /market/fx": "Currency rates per US dollar used to show prices in another currency (CoinGecko, hourly)",
  "GET /market/prices": "Prices for up to 100 mints", "GET /market/batch": "Market data for up to 100 assets", "GET /market/status": "Market data provider health",
  "GET /scanner/token/{address}": "On-chain token scan with indicators", "GET /scanner/wallet/{address}": "Public wallet holdings and indicators",
  "GET /scanner/wallet/{address}/transactions": "Recent wallet transactions",
  "GET /trust/{address}": "OZRAN Trust Score: rule-based risk report for a token mint (cached about 2 minutes)",
  "POST /simulator": "Run the Launch Simulator on a configuration (simulation only: no chain access)",
  "POST /tokens/prepare": "Prepare a token creation (server-computed fee, metadata URI)", "GET /tokens/fees": "Current token creation fee for a network",
  "GET /tokens": "My tokens and creation attempts", "GET /tokens/{id}": "One of my tokens", "GET /tokens/{id}/state": "Live on-chain mint state",
  "POST /tokens/{id}/actions": "Record an authority change after on-chain verification", "PATCH /tokens/{id}/metadata": "Update off-chain metadata (mutable tokens only)",
  "GET /tokens/creations/{id}": "Creation status (re-verified on-chain)", "POST /tokens/creations/{id}/submit": "Submit the creation transaction signature",
  "GET /tokens/metadata/{id}": "Public token metadata JSON (the on-chain URI)",
  "GET /projects": "Public directory of approved projects", "POST /projects": "Create a project draft", "GET /projects/mine": "My projects",
  "GET /projects/{id}": "Project by id or slug with live token and pool data", "PATCH /projects/{id}": "Edit a project (approved projects return to review)",
  "DELETE /projects/{id}": "Delete a draft or rejected project", "POST /projects/{id}/submit": "Submit for moderator review", "PUT /projects/{id}/launch": "Save planned launch parameters (informational)", "GET /admin/revenue": "Ledger of on-chain verified platform fees and refunds; search by receipt number, wallet or transaction (JSON or CSV)", "GET /admin/fees/history": "Fee schedule change history", "GET /fees/receipts": "Your platform fee receipts", "GET /fees/receipts/{id}": "One of your fee receipts", "GET /projects/{id}/sale": "On-chain sale state read from the launchpad program", "POST /projects/{id}/sale": "Attach a verified on-chain sale account to an approved project",
  "GET /trade/quote": "Jupiter quote", "GET /trade/fee": "OZRAN swap fee for pool trades (rate and treasury)", "POST /trade/swap": "Build an unsigned swap transaction from a server-side quote", "POST /trade/record": "Record a swap after on-chain verification",
  "GET /trade/history": "My swap history (JSON or CSV)", "POST /trade/limit/create": "Build an unsigned limit order", "POST /trade/limit/execute": "Relay a user-signed limit order transaction",
  "POST /trade/limit/cancel": "Build an unsigned cancel transaction", "GET /trade/limit/orders": "Limit orders for a wallet",
  "GET /vaults": "My vaults", "POST /vaults": "Register a Squads vault (membership verified on-chain) or a watch-only address", "GET /vaults/{id}": "Live vault state",
  "DELETE /vaults/{id}": "Remove a vault from my list", "POST /vaults/build": "Build unsigned Squads transactions (create, propose, vote, execute)",
  "GET /vaults/{id}/proposals": "Proposals with on-chain status", "POST /vaults/{id}/proposals": "Attach notes to a verified proposal",
  "GET /portfolio": "Balances and value across my linked wallets", "GET /analytics/me": "My recorded activity over time",
  "GET /status": "Live dependency health", "GET /platform/stats": "Public platform statistics", "GET /platform/network": "Live Solana mainnet slot, epoch and throughput", "GET /platform/transparency": "Public on-chain-verified activity, fee revenue and addresses", "GET /tokens/similar": "Existing tokens that already use a ticker or name (advisory)",
  "GET /admin/overview": "Admin overview counts", "GET /admin/users": "Search users (JSON or CSV)", "GET /admin/users/{id}": "User detail with the platform fees paid",
  "PATCH /admin/users/{id}": "Change user status or admin role", "GET /admin/roles": "Roles and permissions", "POST /admin/roles": "Create a role",
  "PATCH /admin/roles/{id}": "Replace a role's permissions", "DELETE /admin/roles/{id}": "Delete an unused role", "GET /admin/fees": "Fee schedule",
  "PUT /admin/fees": "Set a fee (implemented fees only, with limits)", "GET /admin/projects": "Moderation queue", "POST /admin/projects/{id}/review": "Approve, reject, suspend or feature a project",
  "GET /admin/reports": "Daily report series or CSV export; fees for one network at a time", "GET /admin/audit": "Audit log (JSON or CSV)", "POST /errors": "Report a scrubbed client-side error (rate limited)", "GET /admin/errors": "Grouped error reports", "PATCH /admin/errors/{id}": "Resolve or reopen an error group",
  "GET /admin/copy-blocks": "Copy-trading block-list", "PATCH /copy-trade/automation": "Set take-profit / stop-loss alerts for the vault automation", "POST /admin/copy-blocks": "Block a leader or token from automated copy buys", "DELETE /admin/copy-blocks/{id}": "Remove a copy-trading block",
  "POST /uploads": "Upload an image (PNG, JPEG, WebP, GIF; 2 MB)", "GET /uploads/{name}": "Serve an uploaded image",
  "POST /rpc/{network}": "Allow-listed read-only Solana JSON-RPC proxy",
  "GET /me": "My account", "DELETE /me": "Delete my account", "GET /me/activity": "My recent activity", "GET /me/login-history": "My sign-in history",
  "PATCH /me/profile": "Update my profile", "GET /me/sessions": "My active sessions", "DELETE /me/sessions": "Sign out all other sessions", "DELETE /me/sessions/{id}": "Revoke a session",
  "GET /me/settings": "My settings", "PATCH /me/settings": "Update my settings", "GET /me/summary": "Dashboard summary",
  "GET /health": "Health: liveness, or readiness with ?ready=1 (database check, 503 when not ready)",
  "GET /platform/roadmap": "Roadmap status changes made by administrators, each with its reason and evidence, newest first",
  "GET /admin/roadmap": "Roadmap status changes (admin)", "POST /admin/roadmap": "Change a roadmap item's status; finished statuses need an evidence link (admin.settings.manage)",
  "GET /platform/token-hub": "Display settings of the $OZRN page: hidden optional sections and the progress note",
  "GET /admin/token-hub": "Display settings of the $OZRN page (admin)", "PUT /admin/token-hub": "Change the display settings of the $OZRN page (admin.settings.manage)",
  "GET /platform/treasury": "OZRAN's own wallets by purpose, with balances and latest movements read from the chain",
  "GET /admin/config": "Release flags and which services are configured (names only, never values)",
  "POST /reports": "Report a project, a launch or a token made here to staff (no account needed; 5 an hour)",
  "GET /admin/content-reports": "What was reported, with the present state of each project, launch or token",
  "PATCH /admin/content-reports/{id}": "Decide a report: remove the content, close it without a breach, or put content back (30 days); a reason is required",
  "GET /admin/launches": "Curve launches with their migration state, and tokens created here", "PATCH /admin/launches/{id}": "Hide or show a curve in the lists, or let its automatic migration try again",
  "GET /admin/signals": "Referral and sign-up patterns that may mean abuse, for a person to review",
  "GET /admin/second-factor": "Whether your second factor is on and was given in this session",
  "POST /admin/second-factor": "Start setting up an authenticator app", "PUT /admin/second-factor": "Turn the second factor on with a first code; returns the recovery codes once",
  "PATCH /admin/second-factor": "Give the code for this session, or turn the second factor off",
  "DELETE /admin/second-factor/{userId}": "Remove another administrator's second factor (Super Admin)",
  "GET /platform/announcements": "Published announcements, newest first (topic=platform or token)", "GET /platform/community-links": "Official links and the extra community links",
  "GET /platform/ozrn": "$OZRN launch state: configured mint, on-chain checks and whether trading may open", "GET /platform/ozrn/activity": "Recent $OZRN trades of its largest pool (GeckoTerminal); empty before launch",
  "GET /admin/announcements": "Announcements in every state (admin)", "POST /admin/announcements": "Write an announcement (admin.settings.manage)", "PATCH /admin/announcements/{id}": "Edit, publish or archive an announcement (admin.settings.manage)",
  "GET /admin/community-links": "Extra community links (admin)", "PUT /admin/community-links": "Replace the extra community links (admin.settings.manage)",
  "GET /platform/incidents": "Public incident history", "GET /platform/security": "Security Center facts: program upgrade authorities, audit-log chain, emergency switches",
  "GET /admin/incidents": "List incidents (admin)", "POST /admin/incidents": "Publish an incident (admin.settings.manage)", "POST /admin/incidents/{id}/updates": "Add an incident update and set its status (admin.settings.manage)",
  "GET /v1/me": "Developer API: my public account summary (key scope account:read)", "GET /v1/me/transactions": "Developer API: my recorded transactions (key scope transactions:read)",
  "GET /v1/me/creator": "Developer API: my tokens, curves, projects, locks and fees (key scope creator:read)",
  "GET /me/api-keys": "My API keys (never the key itself)", "POST /me/api-keys": "Create a read-only API key (shown once)", "DELETE /me/api-keys/{id}": "Revoke an API key",
  "GET /me/webhooks": "My webhook endpoints", "POST /me/webhooks": "Add a webhook endpoint (signing secret shown once)", "PATCH /me/webhooks/{id}": "Change or switch a webhook endpoint on/off",
  "DELETE /me/webhooks/{id}": "Delete a webhook endpoint", "POST /me/webhooks/{id}/test": "Send a signed test event now", "POST /me/webhooks/{id}/rotate": "Rotate the signing secret",
  "GET /me/webhooks/{id}/deliveries": "Last 50 deliveries of a webhook endpoint", "GET /me/referrals": "My referral code and sign-up counts (tracking only, no rewards)",
  "POST /cron/webhooks": "Scheduled webhook delivery (internal; requires the cron key)",
  "GET /me/creator": "Creator Studio: my tokens, curves, projects, locks and indexed fees", "GET /me/transactions": "Transaction Center: my recorded transactions (cursor: before)",
  "GET /me/pnl": "Transaction Center: realized and unrealized profit and loss from my recorded trades (average cost, fees counted)",
  "PATCH /me/wallets/{id}": "Rename or set default wallet", "DELETE /me/wallets/{id}": "Unlink a wallet",
  "GET /notifications": "My notifications", "PATCH /notifications": "Mark notifications read",
  "GET /watched-wallets": "Tracked wallets", "POST /watched-wallets": "Track a wallet", "PATCH /watched-wallets/{id}": "Update a tracked wallet", "DELETE /watched-wallets/{id}": "Stop tracking a wallet",
  "GET /copy-trade/follows": "Wallets I copy-trade", "POST /copy-trade/follows": "Follow a wallet for copy trading",
  "PATCH /copy-trade/follows/{id}": "Update copy-trading settings", "DELETE /copy-trade/follows/{id}": "Stop following a wallet",
  "GET /copy-trade/automation": "Automated copy-trading status, settings and recent executions",
  "POST /copy-trade/automation": "Enable automated buys after verifying the Swig wallet's roles on-chain",
  "DELETE /copy-trade/automation": "Stop automated buys at once (server side)",
  "POST /cron/copy-automation": "Run automated copy-trading buys (scheduled job, cron key required)",
  "GET /copy-trade/signals": "Recent SOL swaps by followed wallets (signals only, never auto-executed)",
  "GET /copy-trade/leader": "Track record of a wallet from its recent on-chain swaps",
  "POST /trade/dca/create": "Unsigned Jupiter recurring-buy (DCA) order for the user to sign", "POST /trade/dca/execute": "Relay a user-signed DCA transaction to Jupiter",
  "POST /trade/dca/cancel": "Unsigned cancel transaction for a DCA order", "GET /trade/dca/orders": "Active or past DCA orders of a wallet (from Jupiter)",
  "GET /push/key": "Web Push public key (null when push is not configured)", "GET /push/subscriptions": "Number of my subscribed devices",
  "POST /push/subscriptions": "Subscribe this device to push notifications", "DELETE /push/subscriptions": "Unsubscribe a device",
  "GET /push/latest": "Newest unread notification, rendered for the service worker", "POST /push/test": "Send myself a test notification",
  "GET /price-alerts": "My price alerts", "POST /price-alerts": "Create a price alert (price and direction read on the server)", "DELETE /price-alerts/{id}": "Delete a price alert",
  "GET /telegram/scan-bot": "Opens the Telegram scan bot (redirect)",
  "POST /telegram/scan-bot": "Messages to the Telegram scan bot (Telegram only; requires the webhook secret)",
  "POST /cron/price-alerts": "Scheduled price-alert check (internal; requires the cron key)",
  "GET /watchlists": "My watchlists", "POST /watchlists": "Create a watchlist", "DELETE /watchlists/{id}": "Delete a watchlist",
  "POST /watchlists/{id}/items": "Add an asset to a watchlist", "DELETE /watchlists/{id}/items": "Remove an asset from a watchlist",
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? walk(p) : f === "route.ts" ? [p] : []; });
}

type Op = { summary: string; tags: string[]; security?: object[]; "x-permission"?: string; parameters?: object[]; responses: object };

export function buildSpec() {
  const paths: Record<string, Record<string, Op>> = {};
  for (const file of walk(API).sort()) {
    if (file.includes("/openapi.json/")) continue;
    const src = readFileSync(file, "utf8");
    const rel = path.relative(API, path.dirname(file)).split(path.sep).join("/");
    const p = "/" + rel.replace(/\[([^\]]+)\]/g, "{$1}");
    const params = [...p.matchAll(/\{([^}]+)\}/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
    const exports = [...src.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\b/g)];
    for (const [i, m] of exports.entries()) {
      const method = m[1];
      // Inspect only this handler's body (up to the next exported handler) so per-method auth is accurate.
      const body = src.slice(m.index, exports[i + 1]?.index ?? src.length);
      const perms = [...new Set([...body.matchAll(/requirePermission\("([^"]+)"[,)]/g)].map((x) => x[1]))];
      const perm = perms.length ? perms.join(" | ") : undefined;
      const scope = /requireApiKey\(req, "([^"]+)"\)/.exec(body)?.[1];
      const auth = perm ? "admin" : scope ? "apiKey" : /require(Active)?User\(\)|requirePermission\(|forEdit: true/.test(body) ? "session" : "public";
      const key = `${method} ${p}`;
      const op: Op = {
        summary: SUMMARIES[key] ?? key,
        tags: [p.split("/")[1]],
        ...(params.length ? { parameters: params } : {}),
        ...(auth === "apiKey" ? { security: [{ apiKey: [scope] }] } : auth !== "public" ? { security: [{ session: [] }] } : {}),
        ...(perm ? { "x-permission": perm } : {}),
        responses: {
          "200": { description: "Success envelope", content: { "application/json": { schema: { $ref: "#/components/schemas/Ok" } } } },
          ...(auth !== "public" ? { "401": { $ref: "#/components/responses/Error" }, "403": { $ref: "#/components/responses/Error" } } : {}),
          "400": { $ref: "#/components/responses/Error" },
          "429": { $ref: "#/components/responses/Error" },
        },
      };
      (paths[p] ??= {})[method.toLowerCase()] = op;
    }
  }
  return {
    openapi: "3.1.0",
    info: { title: "OZRAN API", version: "0.1.0", description: "Internal HTTP API used by the OZRAN app. Non-custodial: endpoints return unsigned transactions and verify signed ones on-chain; no endpoint accepts private keys. Mutating requests must be same-origin." },
    servers: [{ url: "/api" }],
    components: {
      securitySchemes: {
        session: { type: "apiKey", in: "cookie", name: "ozran_session" },
        apiKey: { type: "http", scheme: "bearer", bearerFormat: "ozr_…", description: "Read-only developer key from App → Developer. Scopes: account:read, transactions:read, creator:read." },
      },
      schemas: {
        Ok: { type: "object", required: ["ok", "data"], properties: { ok: { const: true }, data: {} } },
        Error: { type: "object", required: ["ok", "error"], properties: { ok: { const: false }, error: { type: "object", required: ["code", "message"], properties: { code: { type: "string" }, message: { type: "string" }, details: {} } } } },
      },
      responses: { Error: { description: "Error envelope", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } } },
    },
    paths,
  };
}

if (process.argv[1]?.endsWith("gen-openapi.ts")) {
  writeFileSync(OUT, JSON.stringify(buildSpec(), null, 2) + "\n");
  console.log(`wrote ${path.relative(ROOT, OUT)}`);
}
