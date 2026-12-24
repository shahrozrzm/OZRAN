// Test branch only. Read-only: asks Telegram where the alerts go. Prints kinds and yes/no answers; never a name, id, text or token.
const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
const ask = async (m, q = "") => {
  for (let i = 0; i < 3; i++) try { return await (await fetch(`https://api.telegram.org/bot${token}/${m}${q}`, { signal: AbortSignal.timeout(8000) })).json(); } catch { /* the error could hold the address */ }
  return { ok: false, error_code: "network" };
};
const yes = (b) => (b ? "yes" : "no");
const [me, c, hook, up] = await Promise.all([ask("getMe"), ask("getChat", `?chat_id=${encodeURIComponent(chat)}`), ask("getWebhookInfo"), ask("getUpdates")]);
console.log("bot token works:", yes(me.ok && me.result?.is_bot));
console.log("chat found:", yes(c.ok), "| kind:", c.result?.type ?? c.error_code);
console.log("secret has spaces around it:", yes(chat !== chat.trim()), "| is a number:", yes(/^-?\d+$/.test(chat.trim())), "| is a public @name:", yes(chat.trim().startsWith("@")));
console.log("webhook set:", yes(hook.result?.url));
if (!up.ok) console.log("recent messages to the bot: not readable", up.error_code);
else {
  const from = up.result.map((u) => u.message?.chat ?? u.my_chat_member?.chat ?? u.channel_post?.chat).filter(Boolean);
  const ids = new Set(from.map((x) => String(x.id)));
  console.log("chats that wrote to the bot in the last 24 h:", ids.size, "| kinds:", [...new Set(from.map((x) => x.type))].join(",") || "-", "| the alert chat is one of them:", yes(ids.has(String(c.result?.id))));
}
