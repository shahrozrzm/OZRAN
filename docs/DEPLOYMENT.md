# Deployment

OZRAN is a standard Next.js 16 server application with a PostgreSQL database. It runs on any Node.js 22+ host: a container, a VM, or a platform such as Railway, Render, Fly.io or Vercel (on hosts without a persistent disk, use object storage for uploads: see section 4).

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
| `NEXT_PUBLIC_ENABLE_MAINNET` | `true` to allow mainnet features. In CI it comes from the variable `ENABLE_MAINNET`; missing = off |
| `NEXT_PUBLIC_MAINNET_SERVICES` | Which services are open on Mainnet, by name; empty = none, even with Mainnet on. In CI it comes from the variable `MAINNET_SERVICES` (see `ENVIRONMENT.md`) |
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
- **Uploaded images** (token logos and project banners) are always served by the app at `/api/uploads/{name}`. That URL is written into on-chain metadata, so it never changes; only the storage behind it is configurable.
  - **Local disk (default, `STORAGE_DRIVER=local`).** Files go to `./uploads`. Mount a **persistent volume** there. Hosts with ephemeral file systems (serverless platforms, containers without volumes) lose uploads on redeploy.
  - **Database (`STORAGE_DRIVER=db`).** Images are stored as rows in the app's PostgreSQL database. No extra service or payment method needed; suited to logos and banners (2 MB max each). The Cloudflare deployment uses this by default.
  - **Object storage (`STORAGE_DRIVER=s3`).** Any S3-compatible service: AWS S3, Cloudflare R2, Backblaze B2, MinIO and others. Recommended for multi-instance and ephemeral hosts.
    - Keep the bucket **private**. The app reads objects with its own credentials and serves them with strict headers (`Content-Security-Policy: default-src 'none'; sandbox`, `nosniff`).
    - Give the access key permission to read and write objects in that bucket only.
    - If storage becomes unreachable, uploads return a clear error, existing images return `503`, and `/status` shows *Image storage* as down.

  | Variable | Notes |
  |---|---|
  | `STORAGE_DRIVER` | `local` (default), `db` or `s3` |
  | `S3_ENDPOINT` | e.g. `https://<account>.r2.cloudflarestorage.com`, `https://s3.us-east-1.amazonaws.com`, `http://minio:9000` |
  | `S3_REGION` | `auto` for R2 (default); the bucket's region for AWS |
  | `S3_BUCKET` | Bucket name |
  | `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Server-only credentials |
  | `S3_FORCE_PATH_STYLE` | `true` for MinIO and most self-hosted servers |
  | `S3_PREFIX` | Optional key prefix, e.g. `uploads/` |

  An incomplete S3 configuration fails loudly instead of silently falling back to disk.

  **Moving from disk to a bucket:** set the variables, then run `npx tsx scripts/migrate-uploads.ts --dry-run`, then without `--dry-run`. It copies `./uploads` into the bucket, skips objects that already exist, and never deletes local files. Switch `STORAGE_DRIVER` to `s3` and redeploy.

Because token metadata points at your domain, changing domains breaks existing tokens' images and metadata. Keep the old domain redirecting.

## 5. Scaling notes

- **Installable app.** Serve over HTTPS (required for install and the service worker). The app sends `/sw.js` with `Cache-Control: no-cache`; keep your CDN from overriding it so updates reach installed apps. When changing `public/sw.js`, bump its `VERSION`. The worker registers in production builds only.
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
- [ ] Uploads: `STORAGE_DRIVER=db` or `s3` with a private bucket, or a persistent volume for `./uploads`. `/status` shows *Image storage* as operational.
- [ ] Database backups enabled.
- [ ] Legal pages reviewed by counsel. They are marked as drafts until then: remove the notice in `src/components/site/prose.tsx`.
- [ ] Real devnet end-to-end token creation run: `DEVNET_SECRET=<funded devnet key> npx tsx scripts/devnet-create-token.ts`.

## 9. Cloudflare Workers (optional target)

The app also runs on Cloudflare Workers through [OpenNext](https://opennext.js.org/cloudflare). The Node/Docker setup above stays the reference deployment. Persian walkthrough: [CLOUDFLARE.fa.md](CLOUDFLARE.fa.md).

**Requirements**
- **A Workers plan.** The live site runs on the Free plan (December 2026). What that plan allows and where it is tight: [infrastructure/CAPACITY.md](infrastructure/CAPACITY.md).
- **A PostgreSQL database reachable from the internet**, such as Neon, Supabase or your own server with TLS. Workers reach it through **Hyperdrive**.
- **Uploads.** Workers have no disk. `wrangler.jsonc` sets `STORAGE_DRIVER=db` (images in PostgreSQL). For heavier use, create an R2 bucket, set the `S3_*` secrets and switch to `s3`.

**One-time setup**

Run these from your machine with Node 20+.

```bash
npx wrangler login
npx wrangler hyperdrive create ozran-db --connection-string="postgres://USER:PASSWORD@HOST:5432/DB?sslmode=require"
```
Put the returned id into `wrangler.jsonc` → `hyperdrive[0].id`, replacing `REPLACE_WITH_HYPERDRIVE_ID`.

```bash
npx wrangler r2 bucket create ozran-uploads
```
Create an R2 API token (Dashboard → R2 → Manage API tokens) with Object Read & Write on that bucket. Then set the secrets. Each command prompts for the value, which is never stored in git:

```bash
for k in SESSION_SECRET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY HELIUS_API_KEY SOLANA_RPC_MAINNET SOLANA_RPC_DEVNET; do npx wrangler secret put $k; done
```

The remaining non-secret variables are `APP_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_DEFAULT_NETWORK`, `NEXT_PUBLIC_ENABLE_MAINNET`, `NEXT_PUBLIC_MAINNET_SERVICES`, `ADMIN_WALLETS`, `ADMIN_EMAILS`, `PLATFORM_FEE_TREASURY`, `S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com`, `S3_REGION=auto`, `S3_BUCKET=ozran-uploads` and `S3_PREFIX=uploads/`.
- Add them to `vars` in `wrangler.jsonc`.
- `NEXT_PUBLIC_*` values are inlined at build time, so also put them in `.env` before building.

**Migrations.** Workers do not run migrations. From any machine that can reach the database, run:

```bash
DATABASE_URL="postgres://..." npx prisma migrate deploy
```

**Deploy**

```bash
npm ci
npm run cf:deploy
```
- `cf:deploy` runs `prisma generate`, then `scripts/cf-patch-next.mjs`, which makes idempotent compatibility patches for Next 16.5 + OpenNext 1.20 and documents each one. It then builds with `OZRAN_TARGET=cloudflare`, runs `scripts/cf-load-recovery.mjs` (BUG-061; it stops the build if the tools' output has changed) and `scripts/cf-pages-fastpath.mjs`, and uploads.
- Attach your domain in Dashboard → Workers → ozran → Settings → Domains & Routes.

**Local check on workerd**

```bash
CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE="postgres://..." npm run cf:preview
```

**How it differs from Node**
- Each request gets its own Prisma client (`src/lib/server/db.ts`), because Workers do not allow I/O objects to be shared between requests.
- Middleware is `src/middleware.ts` (edge runtime). OpenNext does not support Next's Node middleware yet.
- `STORAGE_DRIVER=local` throws a clear error on Workers.
