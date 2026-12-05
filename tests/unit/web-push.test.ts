import { describe, expect, it } from "vitest";
import { b64url, importVapidKey, isAllowedPushEndpoint, vapidAuthorization } from "@/lib/push/vapid";

describe("push endpoint allowlist (no SSRF)", () => {
  it("accepts the major browser push services", () => {
    for (const u of ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/QJ", "https://wns2-bl2p.notify.windows.com/w/?token=1"]) expect(isAllowedPushEndpoint(u)).toBe(true);
  });
  it("rejects anything else", () => {
    for (const u of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.com/x", "https://169.254.169.254/latest", "https://localhost/x", "https://fcm.googleapis.com:8443/x", "https://u:p@fcm.googleapis.com/x", "not a url"]) expect(isAllowedPushEndpoint(u)).toBe(false);
  });
});

describe("VAPID", () => {
  it("signs a JWT the public key verifies, scoped to the push service origin", async () => {
    const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
    const pub = b64url.encode(new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)));
    const key = await importVapidKey(pub, jwk.d!);
    const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", key, pub, "https://ozran.example", 1_000);
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    expect(m[4]).toBe(pub);
    const claims = JSON.parse(new TextDecoder().decode(b64url.decode(m[2])));
    expect(claims).toEqual({ aud: "https://fcm.googleapis.com", exp: 1_000 + 12 * 3600, sub: "https://ozran.example" });
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, kp.publicKey, b64url.decode(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
    expect(ok).toBe(true);
  });
  it("rejects a malformed public key", async () => {
    await expect(importVapidKey("AAAA", "AAAA")).rejects.toThrow();
  });
});
