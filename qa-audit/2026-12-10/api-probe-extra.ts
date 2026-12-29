import nacl from "tweetnacl"; import bs58 from "bs58"; import { chromium } from "playwright";
const base = "http://localhost:3000";
async function login() { const kp = nacl.sign.keyPair(); const address = bs58.encode(kp.publicKey);
  const c = await (await fetch(base + "/api/auth/wallet/challenge", { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ address }) })).json();
  const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(c.data.message), kp.secretKey));
  const v = await fetch(base + "/api/auth/wallet/verify", { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ address, nonce: c.data.nonce, signature }) });
  return v.headers.get("set-cookie")!.split(";")[0]; }
(async () => {
  const A = await login();
  const body = JSON.stringify({ status: "SUSPENDED", reason: "qa" });
  const u = await fetch(base + "/api/admin/users/clxxxxxxxxxxxxxxxxxxxxxxx", { method: "PATCH", headers: { "Content-Type": "application/json", Origin: base }, body });
  const n = await fetch(base + "/api/admin/users/clxxxxxxxxxxxxxxxxxxxxxxx", { method: "PATCH", headers: { "Content-Type": "application/json", Origin: base, Cookie: A }, body });
  console.log("ADMIN-PATCH valid body: anon", u.status, "user", n.status);
  const role = await fetch(base + "/api/admin/users/clxxxxxxxxxxxxxxxxxxxxxxx", { method: "PATCH", headers: { "Content-Type": "application/json", Origin: base, Cookie: A }, body: JSON.stringify({ roleId: null }) });
  console.log("ADMIN-PATCH self-escalation attempt roleId:null as user", role.status);
  // Draft leak check
  const d = await fetch(base + "/api/projects", { method: "POST", headers: { "Content-Type": "application/json", Origin: base, Cookie: A }, body: JSON.stringify({ name: "QA Draft Leak Probe", tokenName: "QA", tokenSymbol: "QA", network: "devnet", description: "QA audit draft created on the local database only; must never be listed publicly." }) });
  const list = await (await fetch(base + "/api/projects")).text();
  console.log("draft create", d.status, "public list contains draft:", list.includes("QA Draft Leak Probe"));
  // XSS render check
  await fetch(base + "/api/me/profile", { method: "PATCH", headers: { "Content-Type": "application/json", Origin: base, Cookie: A }, body: JSON.stringify({ displayName: "<img src=x onerror=window.__xss=1>" }) });
  const b = await chromium.launch(); const ctx = await b.newContext(); const [name, ...v] = A.split("="); await ctx.addCookies([{ name, value: v.join("="), url: base }]);
  const p = await ctx.newPage(); let dialog = false; p.on("dialog", () => { dialog = true; });
  for (const r of ["/en/app/profile", "/en/app", "/en/app/settings"]) { await p.goto(base + r, { waitUntil: "networkidle", timeout: 90000 }).catch(() => {}); await p.waitForTimeout(1500);
    const res = await p.evaluate(() => ({ xss: (window as unknown as { __xss?: number }).__xss ?? 0, injectedImg: !!document.querySelector('img[src="x"]'), shownAsText: document.body.innerText.includes("<img src=x") }));
    console.log("XSS render", r, JSON.stringify(res), "dialog", dialog); }
  await b.close();
})();
