/**
 * QA page crawler. For each route × locale × viewport × auth state it records: HTTP status, timings, console errors,
 * page errors, failed same-origin requests, broken same-origin images, visible raw i18n keys, horizontal overflow,
 * presence of an <h1>, document direction, sign-in gating, and a screenshot. Output: JSON lines.
 * Usage: node page-crawl.cjs <baseUrl> <routes,comma> <locales,comma> <viewports,comma> <auth:in|out> <out.jsonl> <shotDir>
 */
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const [base, routesArg, locArg, vpArg, auth, outFile, shotDir] = process.argv.slice(2);
const VP = { desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, tablet: { ...devices['iPad Mini'], deviceScaleFactor: 1 }, mobile: { ...devices['iPhone 13'], deviceScaleFactor: 1 } };
(async () => {
  let cookie = null;
  if (auth === 'in') cookie = execSync('cd /home/user/ozran && npx tsx scripts/dev-login.ts ' + base, { encoding: 'utf8' }).trim().split('\n').pop();
  const b = await chromium.launch();
  const out = fs.createWriteStream(outFile, { flags: 'a' });
  for (const vp of vpArg.split(',')) {
    const ctx = await b.newContext(VP[vp]);
    if (cookie) { const i = cookie.indexOf('='); await ctx.addCookies([{ name: cookie.slice(0, i), value: cookie.slice(i + 1), url: base }]); }
    for (const loc of locArg.split(',')) for (const r of routesArg.split(',')) {
      const p = await ctx.newPage(); const rec = { route: r, locale: loc, viewport: vp, auth, consoleErrors: [], pageErrors: [], failed: [] };
      p.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL|net::ERR_CONNECTION|ERR_PROXY/.test(m.text())) rec.consoleErrors.push(m.text().slice(0, 220)); });
      p.on('pageerror', e => rec.pageErrors.push(e.message.slice(0, 220)));
      p.on('response', res => { const u = res.url(); if (u.startsWith(base) && res.status() >= 400) rec.failed.push(`${res.status()} ${u.replace(base, '')}`.slice(0, 160)); });
      const url = `${base}/${loc}${r === '/' ? '' : r}`; const t0 = Date.now();
      try { const resp = await p.goto(url, { waitUntil: 'load', timeout: 60000 }); rec.status = resp ? resp.status() : null; rec.loadMs = Date.now() - t0;
        await p.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => { rec.networkIdleTimeout = true; }); rec.idleMs = Date.now() - t0;
      } catch (e) { rec.gotoError = e.message.slice(0, 160); }
      await p.waitForTimeout(600);
      rec.finalUrl = p.url().replace(base, '');
      Object.assign(rec, await p.evaluate(() => {
        const w = document.documentElement.clientWidth; const over = [];
        for (const el of document.querySelectorAll('body *')) { const r = el.getBoundingClientRect(); if (r.right > w + 2 && r.width > 0 && getComputedStyle(el).position !== 'fixed' && !el.closest('[aria-hidden="true"]')) { over.push((el.tagName + '.' + String(el.className || '')).slice(0, 70)); if (over.length > 2) break; } }
        const text = document.body.innerText;
        const rawKeys = [...new Set((text.match(/\b[a-z][a-zA-Z]+\.[a-z][a-zA-Z]+(\.[a-zA-Z]+)+\b/g) || []).filter(k => !/\.(com|io|ag|org|net|dev|so|app|json|ts|tsx|svg|png)$|^(e\.g|i\.e)\./.test(k)))].slice(0, 5);
        const imgs = [...document.images].filter(i => i.complete && i.naturalWidth === 0 && i.src.startsWith(location.origin)).map(i => i.src.replace(location.origin, '')).slice(0, 5);
        const extImgsBroken = [...document.images].filter(i => i.complete && i.naturalWidth === 0 && !i.src.startsWith(location.origin)).length;
        return { overflowPx: document.documentElement.scrollWidth - w, overflowEls: document.documentElement.scrollWidth > w + 1 ? over : [], h1: document.querySelector('h1')?.innerText.slice(0, 80) ?? null, dir: document.documentElement.dir, lang: document.documentElement.lang, rawKeys, brokenImgs: imgs, extImgsBroken, signInPrompt: /sign in|connect (a |your )?wallet|ورود|войти|登录|iniciar sesión|تسجيل الدخول/i.test(text.slice(0, 4000)), title: document.title, links: [...new Set([...document.querySelectorAll('a[href^="/"]')].map(a => a.getAttribute('href')))].slice(0, 80) };
      }).catch(e => ({ evalError: e.message.slice(0, 120) })));
      const name = `${auth}_${vp}_${loc}${r.replace(/[\/\[\]]/g, '_') || '_home'}.png`;
      if (shotDir) { await p.screenshot({ path: `${shotDir}/${name}` }).catch(() => {}); rec.screenshot = name; }
      out.write(JSON.stringify(rec) + '\n');
      process.stdout.write(`${vp} ${loc}${r} ${rec.status} ${rec.pageErrors.length ? 'PAGEERR ' : ''}${rec.failed.length ? 'HTTPFAIL ' : ''}${rec.overflowPx > 1 ? 'OVERFLOW ' : ''}${rec.rawKeys?.length ? 'KEYS ' : ''}\n`);
      await p.close();
    }
    await ctx.close();
  }
  out.end(); await b.close();
})();
