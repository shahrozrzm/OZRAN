// Browser timings on production (read-only). Chromium, cold cache per page. Prints JSON lines.
const { chromium, devices } = require('playwright');
(async () => {
  const P = 'https://ozran.nova-eb45ca.workers.dev'; const b = await chromium.launch();
  for (const [vp, opts] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['mobile', devices['iPhone 13']]]) for (const r of ['/fa', '/fa/app', '/fa/app/market', '/fa/app/create', '/fa/app/trade']) {
    const ctx = await b.newContext(opts); const p = await ctx.newPage(); let bytes = 0, js = 0, reqs = 0;
    p.on('response', async res => { reqs++; const l = Number(res.headers()['content-length'] || 0); bytes += l; if (/\.js(\?|$)/.test(res.url())) js += l; });
    await p.addInitScript(() => { window.__lcp = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); });
    const t0 = Date.now(); await p.goto(P + r, { waitUntil: 'load', timeout: 60000 }); const load = Date.now() - t0;
    await p.waitForTimeout(2500);
    const m = await p.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; const fcp = performance.getEntriesByName('first-contentful-paint')[0]; return { ttfb: Math.round(n.responseStart), dcl: Math.round(n.domContentLoadedEventEnd), fcp: Math.round(fcp?.startTime ?? -1), lcp: Math.round(window.__lcp), heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1e6).toFixed(1) : null }; });
    console.log(JSON.stringify({ vp, route: r, loadMs: load, ...m, requests: reqs, transferKBknown: Math.round(bytes / 1024), jsKBknown: Math.round(js / 1024) }));
    await ctx.close();
  }
  await b.close();
})();
