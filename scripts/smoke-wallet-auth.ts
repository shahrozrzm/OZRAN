/** Smoke test: SIWS challenge → sign with a throwaway key → verify → session. Usage: tsx scripts/smoke-wallet-auth.ts [baseUrl] */
import nacl from "tweetnacl";
import bs58 from "bs58";

const base = process.argv[2] ?? "http://localhost:3000";
const kp = nacl.sign.keyPair();
const address = bs58.encode(kp.publicKey);
const headers = { "Content-Type": "application/json", Origin: base };

async function main() {
  const c = await fetch(`${base}/api/auth/wallet/challenge`, { method: "POST", headers, body: JSON.stringify({ address }) }).then((r) => r.json());
  if (!c.ok) throw new Error(JSON.stringify(c));
  const sig = bs58.encode(nacl.sign.detached(new TextEncoder().encode(c.data.message), kp.secretKey));

  const bad = await fetch(`${base}/api/auth/wallet/verify`, { method: "POST", headers, body: JSON.stringify({ address, nonce: c.data.nonce, signature: bs58.encode(new Uint8Array(64)) }) });
  console.log("bad signature →", bad.status);
  const replay = await fetch(`${base}/api/auth/wallet/verify`, { method: "POST", headers, body: JSON.stringify({ address, nonce: c.data.nonce, signature: sig }) });
  console.log("reuse burned nonce →", replay.status);

  const c2 = await fetch(`${base}/api/auth/wallet/challenge`, { method: "POST", headers, body: JSON.stringify({ address }) }).then((r) => r.json());
  const sig2 = bs58.encode(nacl.sign.detached(new TextEncoder().encode(c2.data.message), kp.secretKey));
  const v = await fetch(`${base}/api/auth/wallet/verify`, { method: "POST", headers, body: JSON.stringify({ address, nonce: c2.data.nonce, signature: sig2 }) });
  console.log("valid signature →", v.status);
  const cookie = v.headers.get("set-cookie")?.split(";")[0] ?? "";
  const s = await fetch(`${base}/api/auth/session`, { headers: { cookie } }).then((r) => r.json());
  console.log("session user wallets →", s.data.user?.wallets.map((w: { address: string }) => w.address === address));
  const cross = await fetch(`${base}/api/me/profile`, { method: "PATCH", headers: { ...headers, Origin: "https://evil.example", cookie }, body: "{}" });
  console.log("cross-origin mutation →", cross.status);
  const out = await fetch(`${base}/api/auth/logout`, { method: "POST", headers: { ...headers, cookie }, body: "{}" });
  const after = await fetch(`${base}/api/auth/session`, { headers: { cookie } }).then((r) => r.json());
  console.log("logout →", out.status, "session after logout →", after.data.user);
}
main().catch((e) => { console.error(e); process.exit(1); });
