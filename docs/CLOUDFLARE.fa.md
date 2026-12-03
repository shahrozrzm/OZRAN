# راهنمای انتشار OZRAN روی Cloudflare

این راهنما قدم‌به‌قدم توضیح می‌دهد که چطور OZRAN را روی Cloudflare Workers منتشر کنید. همهٔ دستورها را روی کامپیوتر خودتان اجرا کنید. به Node نسخهٔ ۲۰ یا بالاتر نیاز دارید.

## پیش‌نیازها

1. **حساب Cloudflare با پلن Workers Paid.** هزینه‌اش حدود ۵ دلار در ماه است. حجم برنامه حدود ۴٫۸ مگابایت است و پلن رایگان فقط تا ۳ مگابایت را قبول می‌کند.
2. **یک دیتابیس PostgreSQL که از اینترنت در دسترس باشد**، مثل Neon، Supabase یا سرور خودتان با SSL.
3. **فایل‌های پروژه از GitHub**، شاخهٔ `claude/ozran-build`.

## قدم ۱: نصب و ورود

```bash
git clone -b claude/ozran-build https://github.com/shahrozrzm/OZRAN.git
```

```bash
cd OZRAN
```

```bash
npm ci
```

```bash
npx wrangler login
```

## قدم ۲: اتصال دیتابیس (Hyperdrive)

```bash
npx wrangler hyperdrive create ozran-db --connection-string="postgres://USER:PASSWORD@HOST:5432/DB?sslmode=require"
```

این دستور یک `id` برمی‌گرداند. آن را در فایل `wrangler.jsonc` به جای `REPLACE_WITH_HYPERDRIVE_ID` بگذارید.

## قدم ۳: ساخت جدول‌های دیتابیس

```bash
DATABASE_URL="postgres://USER:PASSWORD@HOST:5432/DB?sslmode=require" npx prisma migrate deploy
```

## قدم ۴: فضای ذخیرهٔ عکس‌ها (R2)

Workers هارد دیسک ندارد، پس عکس‌ها باید در R2 ذخیره شوند.

```bash
npx wrangler r2 bucket create ozran-uploads
```

بعد در داشبورد Cloudflare به این مسیر بروید: **R2 ← Manage API tokens**. یک توکن با دسترسی Object Read & Write روی همین باکت بسازید.

## قدم ۵: رمزها (Secrets)

رمزها هیچ‌وقت داخل کد یا گیت قرار نمی‌گیرند. هر دستور مقدار را از خودتان می‌پرسد:

```bash
npx wrangler secret put SESSION_SECRET
```

```bash
npx wrangler secret put S3_ACCESS_KEY_ID
```

```bash
npx wrangler secret put S3_SECRET_ACCESS_KEY
```

```bash
npx wrangler secret put HELIUS_API_KEY
```

- برای `SESSION_SECRET` یک رشتهٔ تصادفی بلند بگذارید. با `openssl rand -hex 32` می‌توانید یکی بسازید.
- اگر RPC اختصاصی دارید، `SOLANA_RPC_MAINNET` و `SOLANA_RPC_DEVNET` را هم به همین روش اضافه کنید.

## قدم ۶: تنظیمات عمومی

این مقدارها را در بخش `vars` فایل `wrangler.jsonc` اضافه کنید:

- `APP_URL` و `NEXT_PUBLIC_APP_URL`: آدرس سایت، مثلاً `https://ozran.io`
- `S3_ENDPOINT`: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
- `S3_REGION`: `auto`
- `S3_BUCKET`: `ozran-uploads`
- `S3_PREFIX`: `uploads/`
- `ADMIN_WALLETS`: آدرس کیف‌پول‌های ادمین
- `PLATFORM_FEE_TREASURY`
- `NEXT_PUBLIC_DEFAULT_NETWORK`
- `NEXT_PUBLIC_ENABLE_MAINNET`

مقدارهایی که با `NEXT_PUBLIC_` شروع می‌شوند هنگام ساخت داخل برنامه قرار می‌گیرند. پس آن‌ها را در فایل `.env` هم بگذارید.

## قدم ۷: انتشار

```bash
npm run cf:deploy
```

در پایان، آدرس `*.workers.dev` را نشان می‌دهد. برای وصل کردن دامنهٔ خودتان به این مسیر بروید: **Workers ← ozran ← Settings ← Domains & Routes**.

## بررسی بعد از انتشار

صفحهٔ `/status` را باز کنید. دیتابیس و فضای ذخیرهٔ عکس باید «operational» باشند.

## تست محلی قبل از انتشار (اختیاری)

```bash
CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE="postgres://..." npm run cf:preview
```

## نکته‌های امنیتی

- کلید خصوصی یا عبارت بازیابی کیف‌پول هیچ‌وقت لازم نیست و نباید جایی وارد شود. برنامه non-custodial است.
- فایل‌های `.env` و `.dev.vars` را هرگز در گیت قرار ندهید.
