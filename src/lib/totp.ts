import { createHmac, timingSafeEqual } from "node:crypto";

/** Time-based one-time codes (RFC 6238): SHA-1, 6 digits, 30 seconds, as every authenticator app uses. Pure; no storage. */
export const STEP_SECONDS = 30;
const DIGITS = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function toBase32(bytes: Uint8Array) {
  let bits = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  return (bits.match(/.{1,5}/g) ?? []).map((x) => ALPHABET[parseInt(x.padEnd(5, "0"), 2)]).join("");
}

export function fromBase32(text: string) {
  let bits = "";
  for (const c of text.replace(/[\s=]/g, "").toUpperCase()) {
    const v = ALPHABET.indexOf(c);
    if (v < 0) throw new Error("Not base32");
    bits += v.toString(2).padStart(5, "0");
  }
  return Uint8Array.from((bits.match(/.{8}/g) ?? []).map((x) => parseInt(x, 2)));
}

export const stepAt = (ms = Date.now()) => Math.floor(ms / 1000 / STEP_SECONDS);

export function codeAt(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeUInt32BE(Math.floor(step / 2 ** 32), 0);
  counter.writeUInt32BE(step % 2 ** 32, 4);
  const mac = createHmac("sha1", fromBase32(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS).padStart(DIGITS, "0");
}

/**
 * The step a code belongs to, or null. One step either side is accepted for clocks that are slightly off. Steps up to
 * `after` are refused, so a code that was seen or used once cannot be used again.
 */
export function matchStep(secret: string, code: string, after: number, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = stepAt(now);
  let found: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code)) && step > after) found ??= step;
  }
  return found;
}

export const otpauthUrl = (secret: string, account: string) =>
  `otpauth://totp/${encodeURIComponent(`OZRAN:${account}`)}?${new URLSearchParams({ secret, issuer: "OZRAN", algorithm: "SHA1", digits: String(DIGITS), period: String(STEP_SECONDS) })}`;
