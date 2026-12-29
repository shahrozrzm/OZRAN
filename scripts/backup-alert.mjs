// Tells the owner on Telegram that the database backup did not finish (TG-2). Run by .github/workflows/db-backup.yml.
// Exits 1 when the message did not arrive, so that it shows in GitHub. Prints no secrets.
import { sendTelegram } from "./uptime-check.mjs";

/** The text for one run. `result` is what GitHub says about the backup job: failure, or cancelled (stopped, or out of time). */
export function backupText({ result, url, test }) {
  if (test) return `🔵 OZRAN: این فقط یک آزمایش است.\nاگر پشتیبان گیری دیتابیس خراب شود، پیام آن به همین جا می آید.\n${url}`;
  return [
    `🔴 OZRAN: پشتیبان گیری دیتابیس ${result === "cancelled" ? "نیمه کاره قطع شد" : "انجام نشد"}`,
    "امروز نسخه پشتیبان تازه ساخته نشد. نسخه های قبلی تا ۳۰ روز می مانند.",
    url,
  ].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const state = await sendTelegram(backupText({ result: process.env.RESULT, url: process.env.RUN_URL, test: process.env.TEST === "true" }));
  console.log(state === "sent" ? "Telegram: sent" : `::error::Telegram message not delivered: ${state}`);
  process.exit(state === "sent" ? 0 : 1);
}
