const { chromium } = require('playwright'); const fs = require('fs');
const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
(async () => { const b = await chromium.launch();
  for (const r of ['/en', '/en/app/market', '/en/app/settings']) { const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    await p.goto('https://ozran.nova-eb45ca.workers.dev' + r, { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(1500); await p.addScriptTag({ content: axe });
    const v = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map(v => ({ id: v.id, html: v.nodes.slice(0, 2).map(n => n.html.slice(0, 160)), why: v.nodes[0].failureSummary.slice(0, 200) })));
    console.log(r, JSON.stringify(v, null, 1)); await p.close(); } await b.close(); })();
