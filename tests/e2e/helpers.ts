import type { APIRequestContext, BrowserContext, Page } from "@playwright/test";
import nacl from "tweetnacl";
import bs58 from "bs58";

/** Signs in with a throwaway keypair exactly as a wallet would (SIWS message signature). No funds involved. */
export async function signIn(request: APIRequestContext, context: BrowserContext, baseURL: string) {
  const kp = nacl.sign.keyPair();
  const address = bs58.encode(kp.publicKey);
  // Sign-ins are limited per address; each test user has an address of its own. Where the server cannot be told one
  // (Cloudflare's runtime sets it), wait as it asks.
  const headers = { Origin: baseURL, "x-forwarded-for": randomIp() };
  let res = await request.post("/api/auth/wallet/challenge", { data: { address }, headers });
  for (let i = 0; res.status() === 429 && i < 3; i++) {
    await new Promise((r) => setTimeout(r, (Number(res.headers()["retry-after"]) || 5) * 1000 + 250));
    res = await request.post("/api/auth/wallet/challenge", { data: { address }, headers });
  }
  if (!res.ok()) throw new Error(`challenge failed: ${res.status()}`);
  const c = await res.json();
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

/**
 * Installs a throwaway Wallet Standard wallet named "Phantom" in the page, the way Phantom's in-app browser
 * injects itself, so the real connect → sign-in flow can be tested. Signing happens in the test process with a
 * fresh keypair; no funds and no real wallet are involved. `connectDelayMs` mimics the approval sheet.
 * `signsTransactions`: it also signs transactions with one signature; only for a test whose network is a stand-in.
 */
export async function installFakePhantom(context: BrowserContext, opts: { name?: string; connectDelayMs?: number; signDelayMs?: number; signMessageFails?: boolean; signsTransactions?: boolean } = {}) {
  const kp = nacl.sign.keyPair();
  const address = bs58.encode(kp.publicKey);
  await context.exposeBinding("__fakeWalletSign", (_src, bytes: number[]) => Array.from(nacl.sign.detached(Uint8Array.from(bytes), kp.secretKey)));
  await context.addInitScript(({ name, address, pk, connectDelayMs, signDelayMs, signMessageFails, signsTransactions }) => {
    const publicKey = Uint8Array.from(pk);
    const listeners: Record<string, ((p: unknown) => void)[]> = {};
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // The wallet adapter takes the chain from the address of the RPC: a test server on localhost is "localnet" to it.
    const chains = ["solana:mainnet", "solana:devnet", ...(signsTransactions ? ["solana:localnet"] : [])];
    const account = { address, publicKey, chains, features: ["solana:signMessage", "solana:signTransaction", ...(signMessageFails ? ["solana:signIn"] : [])], label: "Fake" };
    let accounts: (typeof account)[] = [];
    const icon = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxIDEiLz4=";
    const wallet = {
      version: "1.0.0", name, icon, chains,
      get accounts() { return accounts; },
      features: {
        "standard:connect": { version: "1.0.0", connect: async () => { await sleep(connectDelayMs); accounts = [account]; (listeners.change ?? []).forEach((l) => l({ accounts })); return { accounts }; } },
        "standard:disconnect": { version: "1.0.0", disconnect: async () => { accounts = []; (listeners.change ?? []).forEach((l) => l({ accounts })); } },
        "standard:events": { version: "1.0.0", on: (e: string, l: (p: unknown) => void) => { (listeners[e] ??= []).push(l); return () => { listeners[e] = listeners[e].filter((x) => x !== l); }; } },
        "solana:signMessage": { version: "1.0.0", signMessage: async (...inputs: { message: Uint8Array }[]) => {
          await sleep(signDelayMs);
          if (signMessageFails) throw Object.assign(new Error("Unexpected error"), { code: -32603 });
          const out = [];
          for (const i of inputs) {
            const sig = await (window as unknown as { __fakeWalletSign: (b: number[]) => Promise<number[]> }).__fakeWalletSign(Array.from(i.message));
            out.push({ signedMessage: i.message, signature: Uint8Array.from(sig) });
          }
          return out;
        } },
        // The wallet's own sign-in request: it writes the text itself, in the standard's order.
        ...(signMessageFails ? { "solana:signIn": { version: "1.0.0", signIn: async (...inputs: Record<string, string>[]) => {
          await sleep(signDelayMs);
          const out = [];
          for (const i of inputs) {
            const text = `${i.domain} wants you to sign in with your Solana account:\n${i.address}\n\n${i.statement}\n\nURI: ${i.uri}\nVersion: ${i.version}\nNonce: ${i.nonce}\nIssued At: ${i.issuedAt}\nExpiration Time: ${i.expirationTime}`;
            const signedMessage = new TextEncoder().encode(text);
            const sig = await (window as unknown as { __fakeWalletSign: (b: number[]) => Promise<number[]> }).__fakeWalletSign(Array.from(signedMessage));
            out.push({ account, signedMessage, signature: Uint8Array.from(sig) });
          }
          return out;
        } } } : {}),
        "solana:signTransaction": { version: "1.0.0", supportedTransactionVersions: ["legacy", 0], signTransaction: async (...inputs: { transaction: Uint8Array }[]) => {
          if (!signsTransactions) throw new Error("not supported in tests");
          const out = [];
          for (const i of inputs) {
            // One signature: its count (1 byte), 64 bytes, then the message that is signed.
            const sig = await (window as unknown as { __fakeWalletSign: (b: number[]) => Promise<number[]> }).__fakeWalletSign(Array.from(i.transaction.slice(65)));
            const signedTransaction = Uint8Array.from(i.transaction);
            signedTransaction.set(sig, 1);
            out.push({ signedTransaction });
          }
          return out;
        } },
      },
    };
    const register = ({ register }: { register: (w: unknown) => void }) => register(wallet);
    window.addEventListener("wallet-standard:app-ready", (e) => register((e as CustomEvent).detail));
    try { window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register })); } catch { /* ignore */ }
  }, { name: opts.name ?? "Phantom", address, pk: Array.from(kp.publicKey), connectDelayMs: opts.connectDelayMs ?? 400, signDelayMs: opts.signDelayMs ?? 200, signMessageFails: !!opts.signMessageFails, signsTransactions: !!opts.signsTransactions });
  return { address };
}

/** A phone opens the Phantom app and leaves the page where it is. Call before the page loads; returns the link tapped last. */
export async function stayOnPhantomLink(context: BrowserContext) {
  await context.addInitScript(() => document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="https://phantom.app/ul/v1/"]');
    if (a) { e.preventDefault(); (window as unknown as { tapped: string }).tapped = a.href; }
  }));
  return (page: Page) => page.evaluate(() => (window as unknown as { tapped: string }).tapped);
}

export const randomIp = () => `10.${[...nacl.randomBytes(3)].join(".")}`;

/**
 * Plays the Phantom app for the phone-browser deeplink flow: requests to phantom.app/ul/v1/{connect,signMessage}
 * are answered the way Phantom answers them, by redirecting back to redirect_link with an encrypted result.
 * A fresh throwaway keypair signs; nothing real is involved. `decline` answers with Phantom's 4001 error.
 * Like the real app on the owner's iPhone (BUG-025), it accepts a Devnet connection but then answers the signature with
 * -32603; `fail` makes it answer so to every request of that kind.
 */
export async function routeFakePhantomDeeplinks(context: BrowserContext, opts: { decline?: "connect" | "sign"; fail?: ("signMessage" | "signIn")[]; changesText?: boolean; ip?: string } = {}) {
  const wallet = nacl.sign.keyPair();
  const phantomBox = nacl.box.keyPair();
  const session = bs58.encode(nacl.randomBytes(32));
  const address = bs58.encode(wallet.publicKey);
  let cluster: string | null = null;
  const seen: string[] = [];
  const broken = { errorCode: "-32603", errorMessage: "Unexpected error" };
  const back = (redirect: string, params: Record<string, string>) => {
    const u = new URL(redirect);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    return u.toString();
  };
  // Sign-ins are limited per address (20 a minute). Each test is another person, so it gets an address of its own;
  // otherwise many tests at once from this one computer meet the limit and the page rightly shows an error.
  const ip = opts.ip ?? randomIp();
  await context.route(/\/api\/auth\/(wallet\/|app-link)/, (route) => route.continue({ headers: { ...route.request().headers(), "x-forwarded-for": ip } }));
  await context.route("https://phantom.app/ul/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const q = url.searchParams;
    const redirect = q.get("redirect_link")!;
    const dappPub = bs58.decode(q.get("dapp_encryption_public_key")!);
    const shared = nacl.box.before(dappPub, phantomBox.secretKey);
    const seal = (obj: unknown) => {
      const nonce = nacl.randomBytes(24);
      return { nonce: bs58.encode(nonce), data: bs58.encode(nacl.box.after(new TextEncoder().encode(JSON.stringify(obj)), nonce, shared)) };
    };
    let location: string;
    const method = url.pathname.split("/").pop()!;
    seen.push(method);
    if (method === "signIn") {
      const i = JSON.parse(new TextDecoder().decode(bs58.decode(q.get("payload")!))) as Record<string, string>;
      const message = `${i.domain} wants you to sign in with your Solana account:\n${i.address}\n\n${i.statement}\n\nURI: ${i.uri}\nVersion: ${i.version}\nNonce: ${i.nonce}\nIssued At: ${i.issuedAt}\nExpiration Time: ${i.expirationTime}`;
      const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(opts.changesText ? message + " " : message), wallet.secretKey));
      location = back(redirect, opts.fail?.includes("signIn") ? broken : { phantom_encryption_public_key: bs58.encode(phantomBox.publicKey), ...seal({ address, session, signature }) });
    } else if (method === "connect") {
      cluster = q.get("cluster");
      location = opts.decline === "connect"
        ? back(redirect, { errorCode: "4001", errorMessage: "User rejected the request." })
        : back(redirect, { phantom_encryption_public_key: bs58.encode(phantomBox.publicKey), ...seal({ public_key: address, session }) });
    } else {
      const opened = nacl.box.open.after(bs58.decode(q.get("payload")!), bs58.decode(q.get("nonce")!), shared);
      const payload = JSON.parse(new TextDecoder().decode(opened!)) as { message: string; session: string };
      if (payload.session !== session) throw new Error("wrong session");
      const signature = bs58.encode(nacl.sign.detached(bs58.decode(payload.message), wallet.secretKey));
      location = cluster === "devnet" || opts.fail?.includes("signMessage") ? back(redirect, broken) : opts.decline === "sign"
        ? back(redirect, { errorCode: "4001", errorMessage: "User rejected the request." })
        : back(redirect, seal({ signature }));
    }
    // An HTML page that sends the browser back, rather than an HTTP 302: WebKit cannot fulfil a route with a redirect.
    await route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><script>location.replace(${JSON.stringify(location)})</script>` });
  });
  return { address, seen };
}
