"""Turns the raw QA result files into Markdown tables used by docs/QA_FULL_AUDIT_REPORT.md.
Usage: python3 make-tables.py <qa-dir>  -> writes <qa-dir>/tables/*.md and prints counts as JSON."""
import json, os, sys, collections
q = sys.argv[1]
os.makedirs(f"{q}/tables", exist_ok=True)
counts = collections.Counter()

# ---- pages
rows = [json.loads(l) for l in open(f"{q}/logs/crawl-local.jsonl")]
def page_status(r):
    route = r["route"]
    expect404 = route == "/no-such-page"
    issues = []
    if r.get("gotoError"): issues.append("load error: " + r["gotoError"][:60])
    if r.get("status") is None: issues.append("no response")
    elif r["status"] >= 500: issues.append(f"HTTP {r['status']}")
    elif r["status"] == 404 and not expect404: issues.append("HTTP 404")
    if r.get("pageErrors"): issues.append("JS error: " + r["pageErrors"][0][:80])
    if r.get("overflowPx", 0) > 1: issues.append(f"horizontal overflow {r['overflowPx']}px")
    if r.get("rawKeys"): issues.append("raw i18n keys: " + ", ".join(r["rawKeys"][:3]))
    if r.get("brokenImgs"): issues.append("broken same-origin images: " + ", ".join(r["brokenImgs"][:2]))
    unexpected = [f for f in r.get("failed", []) if not (("nonexistent-id" in route or expect404) and f.startswith("404"))]
    if unexpected: issues.append("failed requests: " + "; ".join(unexpected[:2]))
    ce = [c for c in r.get("consoleErrors", []) if "Failed to load resource" not in c]
    if ce: issues.append("console: " + ce[0][:80])
    return ("FAIL" if issues else "PASS"), issues
by = collections.defaultdict(list)
for r in rows:
    s, issues = page_status(r)
    counts["page_" + s] += 1
    by[r["route"]].append((r, s, issues))
lines = ["| # | Route | Runs (locale/viewport/auth) | Result | HTTP | Worst load→idle (dev server) | h1 (en desktop) | Issues |", "|---|---|---|---|---|---|---|---|"]
for i, (route, lst) in enumerate(sorted(by.items()), 1):
    res = "FAIL" if any(s == "FAIL" for _, s, _ in lst) else "PASS"
    https = "/".join(sorted({str(r.get("status")) for r, _, _ in lst}))
    worst = max((r.get("idleMs") or 0) for r, _, _ in lst)
    h1 = next((r.get("h1") for r, _, _ in lst if r["locale"] == "en" and r["viewport"] == "desktop" and r["auth"] == "in"), None) or "—"
    iss = sorted({x for _, _, ii in lst for x in ii})
    runs = len(lst)
    lines.append(f"| P-{i:02d} | `{route}` | {runs} | {res} | {https} | {worst} ms | {str(h1).replace('|', '/')[:50]} | {'; '.join(iss)[:300] or '—'} |")
open(f"{q}/tables/pages.md", "w").write("\n".join(lines) + "\n")
gating = [r for r in rows if r["auth"] == "out" and r["route"].startswith("/app/") and r["route"] not in ("/app/market", "/app/scanner/token", "/app/scanner/wallet", "/app/launchpad", "/app/analytics")]
open(f"{q}/tables/gating.md", "w").write("| Route (signed out) | Sign-in prompt visible | Final URL |\n|---|---|---|\n" + "\n".join(f"| `{r['route']}` | {'yes' if r.get('signInPrompt') else 'no'} | `{r.get('finalUrl')}` |" for r in gating) + "\n")

# ---- api
for name in ["api-results", "admin-results"]:
    p = f"{q}/api/{name}.json"
    if not os.path.exists(p): continue
    data = json.load(open(p))
    for d in data: counts[f"api_{d['status']}"] += 1
    t = ["| ID | Area | Action | Expected | Actual | Status |", "|---|---|---|---|---|---|"]
    t += [f"| {d['id']} | {d.get('area', 'admin')} | {d['action'].replace('|', '/')} | {d['expected'].replace('|', '/')} | {str(d['actual']).replace('|', '/')[:120]} | {d['status']} |" for d in data]
    open(f"{q}/tables/{name}.md", "w").write("\n".join(t) + "\n")
print(json.dumps(counts))
