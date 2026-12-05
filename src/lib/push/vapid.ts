/**
 * Web Push with VAPID (RFC 8292), WebCrypto only, so it runs on Cloudflare Workers and Node alike.
 * Pushes carry no payload (no RFC 8291 encryption needed): the service worker fetches the text over the
 * signed-in session, so notification content never passes through the browser vendor's push service.
 */

/** Push services of the major browsers. The server only ever POSTs to these hosts (no SSRF via a crafted endpoint). */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

export function isAllowedPushEndpoint(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && PUSH_HOSTS.some((r) => r.test(u.hostname));
  } catch {
    return false;
  }
}

export const b64url = {
  encode(bytes: Uint8Array) {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  decode(s: string) {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  },
};

/** Imports the VAPID private key (base64url `d`) with its public point (base64url, 65-byte uncompressed). */
export async function importVapidKey(publicKey: string, privateKey: string) {
  const pub = b64url.decode(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID_PUBLIC_KEY must be an uncompressed P-256 point");
  return crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", d: privateKey, x: b64url.encode(pub.slice(1, 33)), y: b64url.encode(pub.slice(33, 65)), ext: false },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

/** `Authorization` header value for one push service origin. */
export async function vapidAuthorization(endpoint: string, key: CryptoKey, publicKey: string, subject: string, nowSec = Math.floor(Date.now() / 1000)) {
  const enc = (o: object) => b64url.encode(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({ aud: new URL(endpoint).origin, exp: nowSec + 12 * 3600, sub: subject })}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned)));
  return `vapid t=${unsigned}.${b64url.encode(sig)}, k=${publicKey}`;
}
