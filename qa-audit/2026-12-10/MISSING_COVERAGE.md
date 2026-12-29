# Missing coverage — QA audit 2026-12-10

## BLOCKED (cannot be done from the test container)

| Item | Why blocked | What is required |
|---|---|---|
| Firefox, Edge, Safari / iOS Safari | Only Chromium is installed; installing browsers is not allowed here | Run the Playwright suite with `firefox` and `webkit` projects on CI or a local machine |
| Full Google sign-in | Needs a real Google account and human consent screen | Manual test on production: sign in, check profile, sign out |
| Phantom browser extension | Needs the real extension and a human | Manual test: connect, sign challenge, reject signature, switch account |
| Phantom mobile (deep link / in-app browser) | Needs a phone | Manual test on iOS and Android |
| Web push delivery | Needs a real browser push endpoint on a device | Subscribe on a phone, trigger a price alert |
| Email (Resend) | `RESEND_API_KEY` not configured | Add the key as a GitHub secret, then test |
| S3 storage driver | Needs a real S3 endpoint (production uses the DB driver) | S3 credentials in a test environment |
| Copy-trading / auto-sell server executor, live on Devnet | Needs `COPY_AUTOMATION_NETWORKS=devnet`, `SWIG_EXECUTOR_KEY` (GitHub secret), funded executor, devnet leader wallet | Your approval + secrets, then one manual workflow run |
| Deployed program bytecode vs source | Needs a verifiable (docker) build | `solana-verify` / `anchor build --verifiable` job |
| Any Mainnet transaction (M1–M6) | Forbidden by project rules without explicit approval | Your explicit approval, a dedicated wallet, small amounts |

## NOT TESTED (possible in a later round)

| Item | Note |
|---|---|
| Load / stress testing | Not run against production, to avoid affecting it |
| Concurrency on production Postgres | Covered only by local DB integration tests (unique constraints, duplicate execution claim) |
| Visual regression baseline | Screenshots taken, no baseline comparison yet |
| Screen-reader walkthrough | Only automated axe scan |
| Limit orders / DCA live orders | Jupiter trigger/recurring APIs are Mainnet-only |
| Cron jobs on production | Only checked that calls without the cron key are refused |
| New Devnet transactions | Audit chose to spend no SOL; existing 32 signatures were re-verified |
