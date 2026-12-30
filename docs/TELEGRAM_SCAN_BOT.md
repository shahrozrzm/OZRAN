# Telegram scan bot

A person sends the bot a token address, or a link that holds one, and gets the main results of the token scanner with a
button to the full scan. In a group it answers `/scan <address>`, and `/scan` as a reply to a message with an address.

## How it works

- Telegram calls `POST /api/telegram/scan-bot`. The answer is the body of that response, so the Worker never holds the
  bot's key. Code: `src/app/api/telegram/scan-bot/route.ts`, `src/lib/telegram/scan-bot.ts`; words shared with the
  site's share picture: `src/lib/scan-share.ts`.
- The route answers 404 until `TELEGRAM_SCAN_SECRET` and `TELEGRAM_SCAN_BOT` are set. Telegram sends the secret in a
  header; it is compared in constant time.
- Mainnet only. It reads public chain and market data: no session, no database, no signature, no transaction.
- Nothing about the person or the chat is stored. The number in the rate limit (10 messages a minute for each person)
  stays in memory, per Worker instance.
- It answers in the language of the person's Telegram when the site has it, else in English.
- `/scan` alone asks for the address; the person's reply to that question is scanned. Administrators who write
  anonymously and people who write as a channel are answered too; other bots are not.
- In a group an address without a command gets an answer only when it is a token. With Telegram's default privacy mode
  the bot does not see such messages at all.

- The address of a wallet, sent in a private chat or with `/scan`: its SOL balance, the value in dollars when the price is
  known, the date of its last transaction and a button to the wallet scanner. One small look at the chain; the bot never
  lists the tokens, because the answer for a big wallet can be megabytes. An address that is neither a token nor a wallet
  (a pool, a program) gets "no token with this address".

## Setting up

1. Create the bot with @BotFather and store its key as the GitHub Actions secret `TELEGRAM_SCAN_BOT_TOKEN`.
2. Deploy. The step "Connect the Telegram scan bot" stores the two Worker values, asks the live site for one test scan,
   and only then points the bot at the site and sets its command and descriptions in seven languages
   (`scripts/telegram-scan-bot.mjs`).

To replace a leaked key: `/revoke` at @BotFather, store the new key, deploy. To switch the bot off: delete the webhook
(`deleteWebhook`) or the bot at @BotFather; removing the GitHub secret alone does not disconnect it.
