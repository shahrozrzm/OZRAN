// Accessibility scan (axe-core, WCAG 2 A/AA rules) on production pages, read-only. JSON summary per page.
const { chromium } = require('playwright'); const fs = require('fs');
const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
(async () => {
  const P = process.env.A11Y_BASE || 'https://ozran.nova-eb45ca.workers.dev'; const b = await chromium.launch(); const all = [];
  for (const r of ['/en', '/fa', '/en/app', '/fa/app', '/en/app/create', '/en/app/trade', '/en/app/market', '/en/app/launchpad', '/en/app/settings', '/en/fees', '/en/docs']) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    await p.goto(P + r, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {}); await p.waitForTimeout(1500);
    await p.addScriptTag({ content: axe });
    const res = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help })));
    all.push({ route: r, violations: res }); console.log(r, res.map(v => `${v.impact}:${v.id}(${v.nodes})`).join(' ') || 'none');
    await p.close();
  }
  fs.writeFileSync(process.argv[2], JSON.stringify(all, null, 1)); await b.close();
})();
