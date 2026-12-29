"""Read-only: re-check every devnet signature recorded in the docs against devnet RPC (status, error, slot, programs)."""
import json, re, sys, urllib.request
docs = ["docs/EVIDENCE.md", "docs/AUTO_SELL_PLAN.md"]
sigs = []
for d in docs:
    t = open(d).read()
    for s in re.findall(r"(?<![A-Za-z0-9])([1-9A-HJ-NP-Za-km-z]{86,88})(?![A-Za-z0-9])", t):
        if s not in sigs: sigs.append(s)
def rpc(method, params):
    req = urllib.request.Request("https://api.devnet.solana.com", data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(), headers={"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=30))["result"]
out = []
for i in range(0, len(sigs), 100):
    st = rpc("getSignatureStatuses", [sigs[i:i+100], {"searchTransactionHistory": True}])["value"]
    for s, v in zip(sigs[i:i+100], st):
        out.append({"signature": s, "found": v is not None, "err": None if not v else v.get("err"), "slot": None if not v else v.get("slot"), "confirmation": None if not v else v.get("confirmationStatus")})
json.dump(out, open(sys.argv[1], "w"), indent=1)
found = [o for o in out if o["found"]]
print(f"signatures in docs: {len(out)}; found on devnet: {len(found)}; finalized: {sum(o['confirmation']=='finalized' for o in found)}; with error: {sum(o['err'] is not None for o in found)}")
for o in out:
    if not o["found"] or o["err"] is not None: print("NOT OK", o)
