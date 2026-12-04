/**
 * Phantom deeplinks for phone browsers (Safari, Chrome): the page opens the Phantom app to approve, and Phantom
 * sends the user back to OZRAN with the result. Protocol: https://docs.phantom.com/phantom-deeplinks
 *
 * Only public data travels in the URLs. Phantom encrypts its answers to a one-time key pair made here and kept in
 * this browser's localStorage for 15 minutes; the secret half never leaves the browser and is deleted once used.
 * Nothing here can move funds: it connects (shares the public address) and signs the sign-in message.
 */
import nacl from "tweetnacl";
import bs58 from "bs58";

const KEY = "ozran.phantomLink";
const TTL_MS = 15 * 60 * 1000;
const BASE = "https://phantom.app/ul/v1";

type Stored = {
  dappPublic: string;
  dappSecret: string;
  next: string;
  createdAt: number;
  phantomPublic?: string;
  session?: string;
  address?: string;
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
const write = (s: Stored) => localStorage.setItem(KEY, JSON.stringify(s));
export const clearPhantomLink = () => localStorage.removeItem(KEY);

/** The page Phantom returns to, in the current language (English has no prefix). */
export function returnUrl(locale: string, step: "connect" | "sign") {
  const prefix = locale === "en" ? "" : `/${locale}`;
  return `${window.location.origin}${prefix}/auth/phantom?step=${step}`;
}

/** A fresh one-time key pair for a connect request. Call `rememberConnect` with it when the user taps the link. */
export function newConnectRequest(locale: string, network: "devnet" | "mainnet") {
  const kp = nacl.box.keyPair();
  const dappPublic = bs58.encode(kp.publicKey);
  const q = new URLSearchParams({
    app_url: window.location.origin,
    dapp_encryption_public_key: dappPublic,
    redirect_link: returnUrl(locale, "connect"),
    cluster: network === "mainnet" ? "mainnet-beta" : "devnet",
  });
  return { href: `${BASE}/connect?${q}`, dappPublic, dappSecret: bs58.encode(kp.secretKey) };
}

export function rememberConnect(req: { dappPublic: string; dappSecret: string }, next: string) {
  write({ dappPublic: req.dappPublic, dappSecret: req.dappSecret, next, createdAt: Date.now() });
}

function decrypt(s: Stored, phantomPublic: string, nonce: string, data: string) {
  const shared = nacl.box.before(bs58.decode(phantomPublic), bs58.decode(s.dappSecret));
  const opened = nacl.box.open.after(bs58.decode(data), bs58.decode(nonce), shared);
  if (!opened) throw new Error("PHANTOM_DECRYPT");
  return JSON.parse(new TextDecoder().decode(opened)) as Record<string, string>;
}

export type ReturnResult =
  | { ok: true; address: string; signature?: string; next: string }
  | { ok: false; reason: "expired" | "rejected" | "invalid"; message?: string };

/** Reads Phantom's answer from the return URL. Phantom sends errorCode 4001 when the user declines. */
export function readReturn(params: URLSearchParams, step: "connect" | "sign"): ReturnResult {
  const s = read();
  if (!s) return { ok: false, reason: "expired" };
  const err = params.get("errorCode");
  if (err) return { ok: false, reason: err === "4001" ? "rejected" : "invalid", message: params.get("errorMessage") ?? undefined };
  const nonce = params.get("nonce");
  const data = params.get("data");
  try {
    if (step === "connect") {
      const phantomPublic = params.get("phantom_encryption_public_key");
      if (!phantomPublic || !nonce || !data) return { ok: false, reason: "invalid" };
      const d = decrypt(s, phantomPublic, nonce, data);
      if (!d.public_key || !d.session) return { ok: false, reason: "invalid" };
      write({ ...s, phantomPublic, session: d.session, address: d.public_key });
      return { ok: true, address: d.public_key, next: s.next };
    }
    if (!s.phantomPublic || !s.address || !nonce || !data) return { ok: false, reason: "invalid" };
    const d = decrypt(s, s.phantomPublic, nonce, data);
    if (!d.signature) return { ok: false, reason: "invalid" };
    return { ok: true, address: s.address, signature: d.signature, next: s.next };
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
    dapp_encryption_public_key: s.dappPublic,
    nonce: bs58.encode(nonce),
    redirect_link: returnUrl(locale, "sign"),
    payload: bs58.encode(box),
  });
  return `${BASE}/signMessage?${q}`;
}
