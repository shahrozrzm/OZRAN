import type { APIRequestContext, BrowserContext } from "@playwright/test";
import nacl from "tweetnacl";
import bs58 from "bs58";

/** Signs in with a throwaway keypair exactly as a wallet would (SIWS message signature). No funds involved. */
export async function signIn(request: APIRequestContext, context: BrowserContext, baseURL: string) {
  const kp = nacl.sign.keyPair();
  const address = bs58.encode(kp.publicKey);
  const headers = { Origin: baseURL };
  const c = await (await request.post("/api/auth/wallet/challenge", { data: { address }, headers })).json();
  const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(c.data.message), kp.secretKey));
  const v = await request.post("/api/auth/wallet/verify", { data: { address, nonce: c.data.nonce, signature }, headers });
  if (!v.ok()) throw new Error(`verify failed: ${v.status()}`);
  const cookie = v.headers()["set-cookie"]!.split(";")[0];
  const [name, value] = cookie.split("=");
  await context.addCookies([{ name, value, url: baseURL }]);
  return { address, cookie };
}
