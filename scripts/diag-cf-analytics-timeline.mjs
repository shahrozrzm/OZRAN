// Read-only (BUG-002): error-1102 kills per hour and per Worker version (GraphQL Analytics; counts may be sampled by
// Cloudflare, so small numbers are approximate). Shows when kills happened and which deployed version was live.
export async function run({ gql, ACC, NAME, now, H, HOURS }) {
  const from = new Date(now - HOURS * H).toISOString(), to = new Date(now).toISOString();
  const r = await gql(`query($a:string,$n:string,$f:Time,$t:Time){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:10000,filter:{scriptName:$n,datetime_geq:$f,datetime_leq:$t},orderBy:[datetimeHour_ASC]){sum{requests} quantiles{cpuTimeP50 cpuTimeP90} dimensions{datetimeHour status scriptVersion}}}}}`, { a: ACC, n: NAME, f: from, t: to });
  if (r.error) { console.log("graphql hourly:", r.error); return; }
  const rows = r.data.viewer.accounts[0].workersInvocationsAdaptive;
  const hours = new Map(), vers = new Map();
  for (const x of rows) {
    const h = x.dimensions.datetimeHour.slice(0, 13), v = String(x.dimensions.scriptVersion).slice(0, 8);
    const e = hours.get(h) ?? { total: 0, killed: 0, vers: new Set() };
    e.total += x.sum.requests; e.vers.add(v);
    if (x.dimensions.status === "exceededResources") e.killed += x.sum.requests;
    hours.set(h, e);
    const ve = vers.get(v) ?? { first: h, last: h, total: 0, killed: 0 };
    ve.total += x.sum.requests; if (x.dimensions.status === "exceededResources") ve.killed += x.sum.requests;
    if (h < ve.first) ve.first = h; if (h > ve.last) ve.last = h;
    vers.set(v, ve);
  }
  console.log(`== kills (exceededResources = error 1102) per hour, last ${HOURS} h: hour(UTC) invocations killed killed% versions`);
  let quietRun = 0;
  for (const [h, e] of [...hours].sort()) {
    const line = `${h} ${String(e.total).padStart(6)} ${String(e.killed).padStart(5)} ${(e.total ? (100 * e.killed) / e.total : 0).toFixed(1).padStart(5)}% ${[...e.vers].join(",")}`;
    console.log(line);
    quietRun = e.killed ? 0 : quietRun + 1;
  }
  console.log(`hours since the last hour with a kill: ${quietRun}`);
  console.log("\n== per version (first and last hour seen): version first last invocations killed killed%");
  for (const [v, e] of [...vers].sort((a, b) => a[1].first.localeCompare(b[1].first))) console.log(`${v} ${e.first} ${e.last} ${String(e.total).padStart(6)} ${String(e.killed).padStart(5)} ${(e.total ? (100 * e.killed) / e.total : 0).toFixed(1)}%`);
}
