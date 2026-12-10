// UI persistence and keyboard checks on production (read-only: only localStorage/cookies of a fresh browser).
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const P = 'https://ozran.nova-eb45ca.workers.dev'; const b = await chromium.launch(); const out = [];
  const rec = (id, action, expected, actual, pass) => { out.push({ id, action, expected, actual, status: pass ? 'PASS' : 'FAIL' }); console.log(pass ? 'PASS' : 'FAIL', id, action, '=>', actual); };
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage();
  await p.goto(P + '/fa', { waitUntil: 'networkidle' });
  rec('UI-01', 'open /fa', 'html lang=fa dir=rtl', `${await p.getAttribute('html', 'lang')} ${await p.getAttribute('html', 'dir')}`, (await p.getAttribute('html', 'lang')) === 'fa' && (await p.getAttribute('html', 'dir')) === 'rtl');
  await p.goto(P + '/', { waitUntil: 'networkidle' });
  rec('UI-02', 'after visiting /fa, open / (locale persistence via cookie)', 'served in fa', p.url().replace(P, ''), /\/fa/.test(p.url()) || (await p.getAttribute('html', 'lang')) === 'fa');
  const theme0 = await p.evaluate(() => document.documentElement.className);
  await p.evaluate(() => localStorage.setItem('ozran.theme', 'light')); await p.reload({ waitUntil: 'networkidle' });
  const theme1 = await p.evaluate(() => document.documentElement.className);
  rec('UI-03', 'theme stored as light, reload', 'html has class light (not dark)', `${theme0} -> ${theme1}`, /light/.test(theme1) && !/\bdark\b/.test(theme1));
  await p.evaluate(() => localStorage.setItem('ozran.prefs', JSON.stringify({ style: 'cyber', motion: 'off' }))); await p.reload({ waitUntil: 'networkidle' });
  const ds = await p.evaluate(() => ({ style: document.documentElement.dataset.style, motion: document.documentElement.dataset.motion }));
  rec('UI-04', 'saved style=cyber, motion=off, reload', 'applied before paint via boot script', JSON.stringify(ds), ds.style === 'cyber' && ds.motion === 'off');
  // keyboard
  const k = await b.newPage({ viewport: { width: 1440, height: 900 } }); await k.goto(P + '/en/app', { waitUntil: 'networkidle' });
  const seen = [];
  for (let i = 0; i < 12; i++) { await k.keyboard.press('Tab'); seen.push(await k.evaluate(() => { const e = document.activeElement; const s = getComputedStyle(e); return { tag: e.tagName, label: (e.getAttribute('aria-label') || e.innerText || '').trim().slice(0, 24), outline: s.outlineStyle !== 'none' && s.outlineWidth !== '0px' || s.boxShadow !== 'none' }; })); }
  fs.writeFileSync(process.argv[2].replace('.json', '-tab-order.json'), JSON.stringify(seen, null, 1));
  rec('UI-05', 'Tab 12 times on /en/app', 'focus moves to interactive elements with a visible focus ring', `${seen.filter(s => ['A', 'BUTTON', 'INPUT'].includes(s.tag)).length}/12 interactive, ${seen.filter(s => s.outline).length}/12 visible ring`, seen.filter(s => ['A', 'BUTTON', 'INPUT'].includes(s.tag)).length >= 10 && seen.filter(s => s.outline).length >= 10);
  await k.keyboard.press('Control+k'); await k.waitForTimeout(500);
  const pal = await k.evaluate(() => !!document.querySelector('[role="dialog"]'));
  rec('UI-06', 'Ctrl+K on /en/app', 'search palette opens', pal ? 'dialog open' : 'no dialog', pal);
  await k.keyboard.press('Escape'); await k.waitForTimeout(400);
  rec('UI-07', 'Escape', 'palette closes', (await k.evaluate(() => !!document.querySelector('[role="dialog"]'))) ? 'still open' : 'closed', !(await k.evaluate(() => !!document.querySelector('[role="dialog"]'))));
  // refresh deep link
  const d = await b.newPage(); const r = await d.goto(P + '/fa/app/trade/copy', { waitUntil: 'networkidle' }); await d.reload({ waitUntil: 'networkidle' });
  rec('UI-08', 'reload deep link /fa/app/trade/copy', '200 and same page', `${r.status()} ${d.url().replace(P, '')}`, r.status() === 200 && d.url().endsWith('/fa/app/trade/copy'));
  // signed-out gating on a private page
  const g = await b.newPage(); await g.goto(P + '/en/app/portfolio', { waitUntil: 'networkidle' }); await g.waitForTimeout(1500);
  const txt = await g.evaluate(() => document.body.innerText.slice(0, 3000));
  rec('UI-09', 'signed out: open /en/app/portfolio', 'asks to sign in / connect, shows no private data', /sign in|connect/i.test(txt) ? 'sign-in prompt shown' : 'no prompt', /sign in|connect/i.test(txt));
  fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1)); await b.close();
})();
