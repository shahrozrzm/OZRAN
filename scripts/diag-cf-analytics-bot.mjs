// Read-only: calls of the Telegram scan bot, from existing Workers Logs. Prints time, method, status, outcome and duration,
// and the bot's own log lines (kind of chat, kind of question, how it ended). Never a person, a chat or a message.
export async function run({ pageEvents, now, H, HOURS }) {
  const evs = await pageEvents("ozran-diag-bot", { from: now - HOURS * H, to: now }, { filters: [] }, 80);
  const rows = [];
  for (const e of evs) {
    const w = e.$workers ?? {}; const req = w.event?.request;
    const said = JSON.stringify(e.source ?? "");
    if (e.$metadata?.type === "cf-worker-event" ? String(req?.path ?? req?.url ?? "").includes("/api/telegram/scan-bot") : /scan bot/.test(said)) {
      rows.push([e.timestamp, req && e.$metadata?.type === "cf-worker-event"
        ? `${req.method ?? "GET"} ${w.event?.response?.status ?? "?"} ${w.outcome} wall=${w.wallTimeMs ?? "?"} cpu=${w.cpuTimeMs ?? "?"} ${req.headers?.["x-telegram-bot-api-secret-token"] ? "with secret" : ""}`
        : `   log ${said.replace(/[^\w {}":,.-]/g, "").slice(0, 300)}`]);
    }
  }
  rows.sort((a, b) => a[0] - b[0]);
  console.log(`== Telegram scan bot: ${rows.length} lines of ${evs.length} events, last ${HOURS} h`);
  for (const [t, s] of rows.slice(-200)) console.log(new Date(t).toISOString().slice(5, 19), s);
}
