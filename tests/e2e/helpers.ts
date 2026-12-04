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

/**
 * Deletes a test project directly in the database (owners cannot delete a project once it is under review).
 * Uses DATABASE_URL from the environment or from .env; only ever called for projects the test itself created.
 */
export async function removeProject(id: string) {
  const { readFileSync } = await import("node:fs");
  const url = process.env.DATABASE_URL ?? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1];
  if (!url) throw new Error("DATABASE_URL is not set");
  const { Client } = await import("pg");
  const c = new Client({ connectionString: url });
  await c.connect();
  try { await c.query('DELETE FROM "Project" WHERE id = $1', [id]); } finally { await c.end(); }
}

/** Runs SQL against the test database (test setup/cleanup only). */
export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const { readFileSync } = await import("node:fs");
  const url = process.env.DATABASE_URL ?? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1];
  if (!url) throw new Error("DATABASE_URL is not set");
  const { Client } = await import("pg");
  const c = new Client({ connectionString: url });
  await c.connect();
  try { return (await c.query(text, params)).rows as T[]; } finally { await c.end(); }
}
