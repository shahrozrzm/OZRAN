// Opens the interactive parts of public and sign-in pages (wallet dialog, language/theme menus, mobile menu, FAQ) in
// every locale and records console errors, page errors and next-intl MISSING_MESSAGE reports. Read-only.
const { chromium } = require('playwright');
(async () => {
  const base = process.argv[2] || 'http://localhost:3000'; const out = []; const b = await chromium.launch();
  for (const loc of ['en', 'fa', 'ru', 'zh', 'es', 'ar']) for (const [vp, size] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    for (const r of ['', '/fees', '/faq', '/status', '/ozrn', '/auth', '/auth/phantom']) {
      const ctx = await b.newContext({ viewport: size, isMobile: vp === 'mobile' }); const p = await ctx.newPage(); const errs = [];
      p.on('console', (m) => { if (m.type() === 'error' || /MISSING_MESSAGE/.test(m.text())) errs.push(m.text().slice(0, 160)); });
      p.on('pageerror', (e) => errs.push('pageerror ' + String(e).slice(0, 160)));
      const url = `${base}/${loc}${r}`; await p.goto(url, { waitUntil: 'networkidle', timeout: 90000 }).catch((e) => errs.push('nav ' + e.message.slice(0, 80)));
      const clicks = [];
      const tryClick = async (label, loc8r) => { const el = loc8r.first(); if (await el.isVisible().catch(() => false)) { await el.click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(600); clicks.push(label); await p.keyboard.press('Escape').catch(() => {}); await p.waitForTimeout(300); } };
      await tryClick('menu', p.locator('header button[aria-expanded]'));
      await tryClick('language', p.locator('header button:has(svg.lucide-languages)'));
      await tryClick('wallet', p.locator('button:has(svg.lucide-wallet)'));
      await tryClick('faq', p.locator('details summary, [data-state][aria-expanded="false"]'));
      out.push({ url, vp, clicks, errors: errs.filter((e) => !/Failed to load resource|ERR_|net::|status of 40[134]/.test(e)) }); await ctx.close();
    }
  }
  await b.close(); const bad = out.filter((o) => o.errors.length);
  console.log(`${out.length} page states, ${bad.length} with errors`); bad.forEach((o) => console.log(o.url, o.vp, o.clicks.join('+'), JSON.stringify(o.errors.slice(0, 3))));
  require('fs').writeFileSync(process.argv[3] || 'interactions.json', JSON.stringify(out, null, 1));
})();
