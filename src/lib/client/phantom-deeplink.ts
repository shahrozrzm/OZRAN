/**
 * Phantom deeplinks for phone browsers (Safari, Chrome): the page opens the Phantom app to approve, and Phantom
 * sends the user back to OZRAN with the result. Protocol: https://docs.phantom.com/phantom-deeplinks
 *
 * Only public data travels in the URLs. Phantom encrypts its answers to a one-time key pair made here and kept in
 * this browser's localStorage for 15 minutes; the secret half never leaves the browser and is deleted once used.
 * One exception: the iPhone home-screen app. Phantom returns to Safari, whose storage is separate, so there the return
 * address itself carries the one-time key, and the page removes it from the address bar at once. That key only opens
 * Phantom's answer (a public address and a signature that the server gets anyway); it cannot sign or approve anything.
 * Nothing here can move funds: it connects (shares the public address) and signs the sign-in message.
 */
import nacl from "tweetnacl";
import bs58 from "bs58";
import { signInInput } from "@/lib/auth/siws";

const KEY = "ozran.phantomLink";
const TTL_MS = 15 * 60 * 1000;
const BASE = "https://phantom.app/ul/v1";

export type PhantomStep = "connect" | "sign" | "signin";

type Stored = {
  dappPublic: string;
  dappSecret: string;
  next: string;
  createdAt: number;
  phantomPublic?: string;
  session?: string;
  address?: string;
  /** Hash of the home-screen app's secret, when that app started this sign-in. */
  app?: string;
};

function read(): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Stored | null;
    if (!s || Date.now() - s.createdAt > TTL_MS) return null;
    return s;
  } catch {
    return null;
  }
}
const write = (s: Stored) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* blocked: the return page says to start again */ } };
export const clearPhantomLink = () => { try { localStorage.removeItem(KEY); } catch { /* blocked */ } };

/** The page Phantom returns to, in the current language (English has no prefix). */
export function returnUrl(locale: string, step: PhantomStep) {
  const prefix = locale === "en" ? "" : `/${locale}`;
  return `${window.location.origin}${prefix}/auth/phantom?step=${step}`;
}

/**
 * Signing in proves who owns a wallet and belongs to no network, so Phantom is asked for its default one, whatever
 * network the site shows. Asking for Devnet made Phantom on an iPhone accept the connection and then answer the
 * signature with -32603 "Unexpected error" (BUG-025).
 */
const CLUSTER = "mainnet-beta";

/**
 * A fresh one-time key pair for a connect request. Call `rememberConnect` with it when the user taps the link, or
 * `rememberAppLink` with `appSecret` if the request comes from the home-screen app (`forApp`).
 */
export function newConnectRequest(locale: string, forApp = false) {
  const kp = nacl.box.keyPair();
  const dappPublic = bs58.encode(kp.publicKey);
  const dappSecret = bs58.encode(kp.secretKey);
  const appSecret = forApp ? bs58.encode(nacl.randomBytes(32)) : null;
  const app = appSecret ? `&${new URLSearchParams({ app: appLinkId(appSecret), k: dappSecret })}` : "";
  const q = new URLSearchParams({
    app_url: window.location.origin,
    dapp_encryption_public_key: dappPublic,
    redirect_link: returnUrl(locale, "connect") + app,
    cluster: CLUSTER,
  });
  return { href: `${BASE}/connect?${q}`, dappPublic, dappSecret, appSecret };
}

/** Same as `appLinkId` on the server: the start of the SHA-512 of the secret. */
export function appLinkId(secret: string) {
  return Array.from(nacl.hash(new TextEncoder().encode(secret)).slice(0, 32), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Takes over a request that the home-screen app started: its key came along in the address (see the top). */
export function adoptAppRequest(params: URLSearchParams) {
  const app = params.get("app"), k = params.get("k");
  if (!app || !k || !/^[a-f0-9]{64}$/.test(app)) return;
  try {
    const kp = nacl.box.keyPair.fromSecretKey(bs58.decode(k));
    write({ dappPublic: bs58.encode(kp.publicKey), dappSecret: k, next: "/app", createdAt: Date.now(), app });
  } catch { /* not a key: the page then says that it cannot read the answer */ }
}

/** The home-screen app's hash, if that app started the sign-in now in progress. */
export const startedByApp = () => read()?.app ?? null;

/**
 * Phantom's own "sign in" request: it connects and signs in one step, and Phantom writes the message itself from the
 * fields. The second way in, for when Phantom cannot open the plain signature request. `message` is the server's.
 */
export function newSignInRequest(locale: string, message: string) {
  const input = signInInput(message);
  if (!input) return null;
  const kp = nacl.box.keyPair();
  const dappPublic = bs58.encode(kp.publicKey);
  const q = new URLSearchParams({
    app_url: window.location.origin,
    dapp_encryption_public_key: dappPublic,
    redirect_link: returnUrl(locale, "signin"),
    cluster: CLUSTER,
    payload: bs58.encode(new TextEncoder().encode(JSON.stringify(input))),
  });
  return { href: `${BASE}/signIn?${q}`, dappPublic, dappSecret: bs58.encode(kp.secretKey) };
}

/** Opens this site in the browser inside Phantom, where the wallet is present and no switching is needed. */
export function openInPhantomHref(path: string) {
  const origin = window.location.origin;
  return `https://phantom.app/ul/browse/${encodeURIComponent(origin + path)}?ref=${encodeURIComponent(origin)}`;
}

/** `address`: known already when the second way in follows a connection. */
export function rememberConnect(req: { dappPublic: string; dappSecret: string }, next: string, address?: string) {
  const app = address ? startedByApp() : null; // the second way in continues the same sign-in
  write({ dappPublic: req.dappPublic, dappSecret: req.dappSecret, next, createdAt: Date.now(), ...(address ? { address } : {}), ...(app ? { app } : {}) });
}

function decrypt(s: Stored, phantomPublic: string, nonce: string, data: string) {
  const shared = nacl.box.before(bs58.decode(phantomPublic), bs58.decode(s.dappSecret));
  const opened = nacl.box.open.after(bs58.decode(data), bs58.decode(nonce), shared);
  if (!opened) throw new Error("PHANTOM_DECRYPT");
  return JSON.parse(new TextDecoder().decode(opened)) as Record<string, unknown>;
}

const text = (v: unknown) => (typeof v === "string" && v ? v : null);

export type ReturnResult =
  | { ok: true; address: string; signature?: string; next: string }
  | { ok: false; reason: "expired" | "rejected" | "invalid"; message?: string }
  /** Phantom itself failed (any code but 4001). `address` is known if it had connected; `next` is where to go after. */
  | { ok: false; reason: "wallet"; code: string; address: string | null; next: string };

/** Reads Phantom's answer from the return URL. Phantom sends errorCode 4001 when the user declines. */
export function readReturn(params: URLSearchParams, step: PhantomStep): ReturnResult {
  const s = read();
  if (!s) return { ok: false, reason: "expired" };
  const err = params.get("errorCode");
  if (err === "4001") return { ok: false, reason: "rejected", message: params.get("errorMessage") ?? undefined };
  if (err) return { ok: false, reason: "wallet", code: err.replace(/[^-\d]/g, "").slice(0, 8), address: s.address ?? null, next: s.next };
  const nonce = params.get("nonce");
  const data = params.get("data");
  try {
    if (step === "connect") {
      const phantomPublic = params.get("phantom_encryption_public_key");
      if (!phantomPublic || !nonce || !data) return { ok: false, reason: "invalid" };
      const d = decrypt(s, phantomPublic, nonce, data);
      const address = text(d.public_key), session = text(d.session);
      if (!address || !session) return { ok: false, reason: "invalid" };
      write({ ...s, phantomPublic, session, address });
      return { ok: true, address, next: s.next };
    }
    if (step === "signin") {
      const phantomPublic = params.get("phantom_encryption_public_key");
      if (!phantomPublic || !nonce || !data) return { ok: false, reason: "invalid" };
      const d = decrypt(s, phantomPublic, nonce, data);
      const address = text(d.address) ?? text(d.public_key), signature = text(d.signature);
      if (!address || !signature) return { ok: false, reason: "invalid" };
      return { ok: true, address, signature, next: s.next };
    }
    if (!s.phantomPublic || !s.address || !nonce || !data) return { ok: false, reason: "invalid" };
    const d = decrypt(s, s.phantomPublic, nonce, data);
    const signature = text(d.signature);
    if (!signature) return { ok: false, reason: "invalid" };
    return { ok: true, address: s.address, signature, next: s.next };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}

/** The address connected in an earlier step, if this browser still holds the one-time keys. */
export function connectedAddress() {
  return read()?.address ?? null;
}

/** Link that asks Phantom to sign `message` (shown to the user as text) and come back. */
export function signMessageHref(locale: string, message: string) {
  const s = read();
  if (!s?.phantomPublic || !s.session) return null;
  const shared = nacl.box.before(bs58.decode(s.phantomPublic), bs58.decode(s.dappSecret));
  const nonce = nacl.randomBytes(24);
  const payload = JSON.stringify({ message: bs58.encode(new TextEncoder().encode(message)), session: s.session, display: "utf8" });
  const box = nacl.box.after(new TextEncoder().encode(payload), nonce, shared);
  const q = new URLSearchParams({
    app_url: window.location.origin,
    dapp_encryption_public_key: s.dappPublic,
    nonce: bs58.encode(nonce),
    redirect_link: returnUrl(locale, "sign"),
    payload: bs58.encode(box),
  });
  return `${BASE}/signMessage?${q}`;
}
