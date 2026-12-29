/**
 * Draws the picture shown when a public token page is shared (public/og/token/<address>.jpg, 1200x630). Run by hand
 * after the list in src/lib/token-pages.ts changes: node scripts/og-token-images.cjs. The pictures say what a page
 * answers, never the answer: a result would go out of date with the next check. Names are the tokens' own.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require("playwright");
const { mkdirSync, readdirSync, readFileSync, rmSync } = require("node:fs");
const { join } = require("node:path");

const out = join(__dirname, "../public/og/token");
const tokens = JSON.parse(readFileSync(join(__dirname, "../src/data/token-checks.json"), "utf8"));
const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const mark = (size) => `<svg viewBox="0 0 64 64" width="${size}" height="${size}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c5cff"/><stop offset=".5" stop-color="#c9bcff"/><stop offset="1" stop-color="#35d5ff"/></linearGradient></defs>
<path d="M32 6 54.5 19v26L32 58 9.5 45V19z" fill="none" stroke="url(#g)" stroke-width="3.2" stroke-linejoin="round"/><path d="M32 19 43 25.5v13L32 45 21 38.5v-13z" fill="url(#g)"/></svg>`;
const page = (c) => `<!doctype html><meta charset="utf-8"><style>*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;padding:64px 76px;display:flex;flex-direction:column;font-family:Inter,"Helvetica Neue",Arial,sans-serif;color:#eef0ff;background:radial-gradient(760px 520px at 100% 0,#2a2470,transparent 70%),radial-gradient(600px 420px at 0 100%,#0d2b47,transparent 70%),#070914}
.b{display:flex;align-items:center;gap:18px;font-size:30px;letter-spacing:.2em;font-weight:600;color:#aeb6e8}.b span{margin-left:auto;letter-spacing:0;font-size:26px;color:#9aa2cf}
h1{margin-top:auto;font-size:92px;line-height:1.06;letter-spacing:-.03em;font-weight:700;overflow-wrap:anywhere}.y{margin-top:14px;font-size:38px;color:#aeb6e8}
ul{display:flex;flex-wrap:wrap;gap:14px;list-style:none;padding:0;margin-top:40px}li{border:2px solid #343c78;border-radius:999px;padding:12px 24px;font-size:27px;color:#d5daf8}
.a{margin-top:auto;font:24px "DejaVu Sans Mono",monospace;color:#8b93c4}</style>
<div class="b">${mark(58)}OZRAN<span>Solana token check</span></div><h1>${esc(c.name)}</h1>${c.name.toLowerCase() === c.symbol.toLowerCase() ? "" : `<div class="y">${esc(c.symbol)}</div>`}
<ul><li>Who can make more?</li><li>Who can freeze it?</li><li>Who holds the most?</li></ul><div class="a">${c.mint}</div>`;

(async () => {
  mkdirSync(out, { recursive: true });
  const listed = new Set(tokens.map((c) => `${c.mint}.jpg`));
  for (const f of readdirSync(out)) if (!listed.has(f)) rmSync(join(out, f)); // tokens taken off the list
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  for (const c of tokens) {
    await p.setContent(page(c));
    // A long name gets smaller letters until the address at the bottom is on the picture.
    await p.evaluate(() => { const h = document.querySelector("h1"); for (let s = 92; s > 40 && (h.offsetHeight > 200 || document.body.scrollHeight > 630); s -= 6) h.style.fontSize = `${s}px`; });
    await p.screenshot({ path: join(out, `${c.mint}.jpg`), type: "jpeg", quality: 82 });
  }
  await b.close();
  console.log(`${tokens.length} pictures`);
})();
