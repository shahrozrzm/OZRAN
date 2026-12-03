/** Dev helper: sign in with a throwaway keypair and print the session cookie. Usage: tsx scripts/dev-login.ts [baseUrl] */
import nacl from "tweetnacl";
import bs58 from "bs58";

const base = process.argv[2] ?? "http://localhost:3000";
const kp = nacl.sign.keyPair();
const address = bs58.encode(kp.publicKey);
const headers = { "Content-Type": "application/json", Origin: base };

(async () => {
  const c = await fetch(`${base}/api/auth/wallet/challenge`, { method: "POST", headers, body: JSON.stringify({ address }) }).then((r) => r.json());
  const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(c.data.message), kp.secretKey));
  const v = await fetch(`${base}/api/auth/wallet/verify`, { method: "POST", headers, body: JSON.stringify({ address, nonce: c.data.nonce, signature }) });
  if (!v.ok) throw new Error(`verify ${v.status}`);
  console.log(v.headers.get("set-cookie")?.split(";")[0] ?? "");
})().catch((e) => { console.error(e); process.exit(1); });
