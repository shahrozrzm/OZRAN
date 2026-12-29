/**
 * Draws the pictures shown when OZRAN links are shared (public/og/*.png, 1200x630) and the picture of $OZRN
 * (public/token/ozrn.png; once the token exists, that file must not change). Run by hand after a brand change:
 * node scripts/og-images.cjs. They hold no price, date or launch state, so they cannot go out of date.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require("playwright");
const { mkdirSync } = require("node:fs");
const { join } = require("node:path");

const out = join(__dirname, "../public/og");
const mark = (size, id) => `<svg viewBox="0 0 64 64" width="${size}" height="${size}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c5cff"/><stop offset=".5" stop-color="#c9bcff"/><stop offset="1" stop-color="#35d5ff"/></linearGradient></defs>
<path d="M32 6 54.5 19v26L32 58 9.5 45V19z" fill="none" stroke="url(#${id})" stroke-width="3.2" stroke-linejoin="round"/><path d="M32 6v13M54.5 19 43 25.5M54.5 45 43 38.5M32 58V45M9.5 45 21 38.5M9.5 19 21 25.5" stroke="url(#${id})" stroke-width="1.4" opacity=".55"/><path d="M32 19 43 25.5v13L32 45 21 38.5v-13z" fill="url(#${id})"/></svg>`;
const page = (title, sub, small) => `<!doctype html><style>*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;font-family:Inter,"Helvetica Neue",Arial,sans-serif;color:#eef0ff;background:radial-gradient(700px 520px at 86% 46%,#2a2470,transparent 70%),radial-gradient(600px 420px at 0 100%,#0d2b47,transparent 70%),#070914;display:flex;align-items:center;padding:0 84px;gap:56px}
.t{flex:1}.b{font-size:30px;letter-spacing:.24em;font-weight:600;color:#aeb6e8}h1{font-size:84px;line-height:1.04;letter-spacing:-.03em;margin:26px 0 24px;font-weight:700}p{font-size:31px;line-height:1.4;color:#b3b9dd;max-width:640px}.s{margin-top:34px;font-size:24px;color:#7f87b5}</style>
<div class="t"><div class="b">OZRAN</div><h1>${title}</h1><p>${sub}</p><div class="s">${small}</div></div>${mark(330, "g")}`;

(async () => {
  mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [name, ...c] of [
    ["ozran", "Build. Launch.<br>Trade. Manage.", "Non-custodial tools for Solana.", "ozran.ir"],
    ["ozran-token", "OZRAN Token", "The official hub of $OZRN: verified information, announcements and official links.", "Check the official address here first"],
  ]) {
    await p.setContent(page(...c));
    await p.screenshot({ path: join(out, `${name}.png`) });
  }
  // The picture of $OZRN itself: square, readable when a wallet cuts it to a circle.
  mkdirSync(join(__dirname, "../public/token"), { recursive: true });
  await p.setViewportSize({ width: 512, height: 512 });
  await p.setContent(`<!doctype html><style>*{margin:0}body{width:512px;height:512px;display:grid;place-items:center;background:radial-gradient(300px 300px at 50% 46%,#2a2470,transparent 75%),#070914}</style>${mark(450, "t")}`);
  await p.screenshot({ path: join(__dirname, "../public/token/ozrn.png") });
  await b.close();
})();
