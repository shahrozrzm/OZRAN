"""Builds the static inventory (pages, API endpoints with auth/rate-limit markers, models, crons, env refs, tests)."""
import json, os, re, glob, sys
root = sys.argv[1]; out = sys.argv[2]
os.chdir(root)
inv = {}
pages = []
for f in sorted(glob.glob("src/app/[[]locale[]]/**/page.tsx", recursive=True)):
    r = f[len("src/app/[locale]"):-len("/page.tsx")] or "/"
    r = re.sub(r"/\([^)]+\)", "", r) or "/"
    src = open(f).read()
    pages.append({"route": r or "/", "file": f, "dynamic": "force-dynamic" in src, "client": src.lstrip().startswith('"use client"')})
inv["pages"] = pages
apis = []
for f in sorted(glob.glob("src/app/api/**/route.ts", recursive=True)):
    r = "/api" + f[len("src/app/api"):-len("/route.ts")]
    src = open(f).read()
    methods = re.findall(r"export (?:async )?(?:const|function) (GET|POST|PUT|PATCH|DELETE)", src)
    perms = sorted(set(re.findall(r'requirePermission\("([^"]+)"\)', src)))
    apis.append({
        "route": r, "file": f, "methods": methods,
        "requireUser": bool(re.search(r"requireUser|requireActiveUser", src)),
        "permissions": perms,
        "cronSecret": bool(re.search(r"CRON_SECRET|cronSecret|authorization", src, re.I)),
        "rateLimit": "enforceRateLimit" in src or "rateLimit" in src,
        "zod": "z." in src,
    })
inv["apis"] = apis
schema = open("prisma/schema.prisma").read()
inv["models"] = re.findall(r"^model (\w+)", schema, re.M)
inv["enums"] = re.findall(r"^enum (\w+)", schema, re.M)
inv["migrations"] = sorted(os.listdir("prisma/migrations"))
inv["programs"] = {}
for p in glob.glob("programs/*/src/lib.rs"):
    inv["programs"][p.split("/")[1]] = re.findall(r"pub fn (\w+)\(ctx", open(p).read())
env = set()
for f in glob.glob("src/**/*.ts*", recursive=True) + ["worker.ts"]:
    if os.path.exists(f): env |= set(re.findall(r"process\.env\.([A-Z0-9_]+)", open(f).read()))
inv["envRefs"] = sorted(env)
inv["crons"] = re.findall(r'"crons": \[([^\]]+)\]', open("wrangler.jsonc").read())
inv["workflows"] = sorted(os.listdir(".github/workflows"))
inv["tests"] = {k: sorted(glob.glob(g, recursive=True)) for k, g in {"unit": "tests/unit/**/*.ts", "integration": "tests/integration/**/*.ts", "e2e": "tests/e2e/**/*.ts", "rust": "programs/*/tests/*.rs"}.items()}
inv["locales"] = sorted(f[:-5] for f in os.listdir("src/messages") if f.endswith(".json"))
inv["components"] = sorted(d for d in os.listdir("src/components"))
json.dump(inv, open(out, "w"), indent=1)
print(f"pages {len(pages)}  api routes {len(apis)}  handlers {sum(len(a['methods']) for a in apis)}  models {len(inv['models'])}  migrations {len(inv['migrations'])}  env {len(env)}")
print("programs", {k: len(v) for k, v in inv["programs"].items()})
print("tests", {k: len(v) for k, v in inv["tests"].items()})
