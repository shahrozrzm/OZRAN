# Deployment

OZRAN is a standard Next.js 16 server application with a PostgreSQL database. It runs on any Node.js 22+ host: a container, a VM, or a platform such as Railway, Render, Fly.io or Vercel (see the notes on uploads below).

## 1. Prerequisites

- **Node.js** 22 or newer.
- **PostgreSQL** 14 or newer. A managed database with daily backups is recommended.
- **Solana RPC.** A dedicated mainnet endpoint, plus devnet if you offer devnet. The public endpoints are heavily rate limited and not suitable for production traffic.
- **Domain and HTTPS.** HTTPS is mandatory: the session cookie is `Secure` in production, and HSTS is sent.

## 2. Configure

Copy `.env.example` and set at least:

| Variable | Notes |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string; use SSL for managed databases |
| `APP_URL`, `NEXT_PUBLIC_APP_URL` | Public origin, e.g. `https://ozran.io`. Token metadata URIs embed this URL on-chain, so it must be stable. |
| `SESSION_SECRET` | 32+ random bytes (`openssl rand -hex 32`) |
| `SOLANA_RPC_MAINNET` / `SOLANA_RPC_DEVNET` or `HELIUS_API_KEY` | Production RPC |
| `NEXT_PUBLIC_ENABLE_MAINNET` | `true` to allow mainnet features |
| `ADMIN_WALLETS` | Your admin wallet address(es). Super Admin is granted at sign-in. |

Optional settings:
- **Google sign-in:** `GOOGLE_*`. The redirect URI is `${APP_URL}/api/auth/google/callback`.
- **Market data keys:** Jupiter, CoinGecko, Birdeye.
- **Email:** Resend, via `RESEND_API_KEY` and `EMAIL_FROM`.
- **Contact page addresses:** `SUPPORT_EMAIL`, `SECURITY_EMAIL`.
- **Default fee treasury:** `PLATFORM_FEE_TREASURY`.

`NEXT_PUBLIC_*` values are baked in at build time. Rebuild after changing them.

## 3. Build and migrate

```bash
npm ci
npx prisma migrate deploy     # apply migrations (safe to run on every deploy)
npm run db:seed               # idempotent: built-in roles only
npm run build
npm start                     # listens on $PORT (default 3000)
```

Run `prisma migrate deploy` as a release step before new instances start.

## 4. Uploads and metadata durability

- **Token metadata JSON** (the URI written on-chain) is served from the database at `/api/tokens/metadata/{id}`. It stays available as long as the database and `APP_URL` do.
- **Uploaded images** (token logos and project banners) are written to `./uploads` on the server's disk and served at `/api/uploads/{name}`.
  - In production, mount a **persistent volume** at `./uploads`. Hosts with ephemeral file systems (serverless platforms, containers without volumes) lose uploads on redeploy.
  - If you must deploy on such a host, have users supply `https://` image URLs instead.
  - Object-storage support (S3/R2) is **not implemented**.

Because token metadata points at your domain, changing domains breaks existing tokens' images and metadata. Keep the old domain redirecting.

## 5. Scaling notes

- **Rate limits** are in-memory and per instance. This is correct for one instance. With several instances behind a load balancer, add rate limiting at the edge (CDN or WAF), or a shared limiter.
- **Provider cache** is in-memory per instance, with short TTLs. More instances mean proportionally more upstream requests.
- **Sessions** live in PostgreSQL, so any instance can serve any user.

## 6. Outbound network

The server calls:
- your RPC endpoints;
- `lite-api.jup.ag`, or `api.jup.ag` with a key;
- `api.dexscreener.com`, `api.geckoterminal.com`, `api.coingecko.com` / `pro-api.coingecko.com`;
- optionally `public-api.birdeye.so`, `*.helius-rpc.com` and `api.resend.com`.

Hosts that route outbound traffic through an HTTP proxy need `NODE_USE_ENV_PROXY=1` (Node 22+), so `fetch` honours `HTTPS_PROXY`.

## 7. Health and monitoring

- `/status` and `GET /api/status` check the database, both RPC endpoints, Jupiter, DexScreener and CoinGecko. Results are cached for 20 seconds.
- Watch for these entries in the audit log (Admin Center → Audit log): `admin.permission_denied`, failed sign-ins, and `critical` events.

## 8. Going live checklist

- [ ] HTTPS on the final domain; `APP_URL` set to it.
- [ ] Dedicated RPC endpoints configured.
- [ ] `ADMIN_WALLETS` set, and an admin role confirmed in the Admin Center.
- [ ] Fees reviewed in Admin Center → Fees. They are zero unless set, and the public `/fees` page reflects them live.
- [ ] Persistent volume for `./uploads`, or a decision to accept only `https://` image URLs.
- [ ] Database backups enabled.
- [ ] Legal pages reviewed by counsel. They are marked as drafts until then: remove the notice in `src/components/site/prose.tsx`.
- [ ] Real devnet end-to-end token creation run: `DEVNET_SECRET=<funded devnet key> npx tsx scripts/devnet-create-token.ts`.
