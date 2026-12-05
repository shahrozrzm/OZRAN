// Generates a Web Push (VAPID) key pair for OZRAN. Run: node scripts/gen-vapid.mjs
// Put the two values in GitHub → Settings → Secrets and variables → Actions as VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.
// Never share the private key or commit it.
const { subtle } = globalThis.crypto;
const kp = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
const jwk = await subtle.exportKey("jwk", kp.privateKey);
const pub = Buffer.from(await subtle.exportKey("raw", kp.publicKey)).toString("base64url");
console.log(`VAPID_PUBLIC_KEY=${pub}\nVAPID_PRIVATE_KEY=${jwk.d}`);
