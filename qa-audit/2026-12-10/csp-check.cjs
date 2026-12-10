const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const bad = []; let n = 0;
 for (const r of ['/en','/fa','/en/app','/en/app/market','/en/app/market/So11111111111111111111111111111111111111112','/en/app/create','/en/app/trade','/en/app/launchpad','/en/app/analytics','/en/app/settings','/en/app/portfolio','/en/app/trade/copy','/en/app/vaults','/en/auth','/en/fees','/en/docs','/ru/legal/privacy']) {
  const p = await b.newPage(); p.on('console', m => { if (/Content Security Policy|CSP|unsafe-eval|EvalError/i.test(m.text())) bad.push(r + ' ' + m.text().slice(0, 160)); });
  p.on('pageerror', e => bad.push(r + ' pageerror ' + String(e).slice(0, 160)));
  await p.goto((process.env.CSP_BASE || 'http://localhost:3100') + r, { waitUntil: 'networkidle', timeout: 60000 }).catch(e => bad.push(r + ' nav ' + e.message.slice(0, 80)));
  await p.waitForTimeout(1500); n++;
  const btn = p.getByRole('button', { name: /connect wallet/i }).first(); if (await btn.isVisible().catch(() => false)) { await btn.click().catch(() => {}); await p.waitForTimeout(800); }
  await p.close(); }
 console.log(n, 'pages; CSP/eval/page errors:', bad.length); bad.forEach(x => console.log(x)); await b.close(); })();
