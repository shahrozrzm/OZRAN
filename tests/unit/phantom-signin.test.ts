import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bs58 from "bs58";
import { createSignInMessageText } from "@solana/wallet-standard-util";
import { buildSiwsMessage, signInInput, SIWS_STATEMENT } from "@/lib/auth/siws";
import { newConnectRequest, newSignInRequest, readReturn, rememberConnect } from "@/lib/client/phantom-deeplink";

const fields = { domain: "ozran.example", address: "7YttLkHDoNj9wyDur5pM1ejNaAvT9X4eqaYcHQqtj2G5", nonce: "0123456789abcdef0123456789abcdef", issuedAt: "2026-12-24T03:35:38.000Z", expirationTime: "2026-12-24T03:40:38.000Z", statement: SIWS_STATEMENT };
const message = buildSiwsMessage(fields);

describe("sign-in with Phantom on a phone (BUG-025)", () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
    vi.stubGlobal("window", { location: { origin: "https://ozran.example" } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("a wallet that writes the text from our fields writes exactly the server's text", () => {
    expect(createSignInMessageText(signInInput(message)!)).toBe(message);
  });
  it("refuses a text that is not ours", () => {
    expect(signInInput("hello")).toBeNull();
    expect(signInInput(message + "\nResources:\n- https://x.example")).toBeNull();
  });
  it("never asks Phantom for Devnet to sign in", () => {
    for (const r of [newConnectRequest("fa"), newSignInRequest("fa", message)!]) expect(new URL(r.href).searchParams.get("cluster")).toBe("mainnet-beta");
  });
  it("the sign-in request carries the server's fields and comes back to this site", () => {
    const u = new URL(newSignInRequest("fa", message)!.href);
    expect(u.pathname).toBe("/ul/v1/signIn");
    expect(JSON.parse(new TextDecoder().decode(bs58.decode(u.searchParams.get("payload")!)))).toEqual({ ...fields, uri: "https://ozran.example", version: "1" });
    expect(u.searchParams.get("redirect_link")).toBe("https://ozran.example/fa/auth/phantom?step=signin");
  });
  it("tells a failure inside Phantom from the user saying no", () => {
    rememberConnect(newConnectRequest("fa"), "/app/portfolio", fields.address);
    expect(readReturn(new URLSearchParams({ errorCode: "-32603", errorMessage: "Unexpected error" }), "sign")).toEqual({ ok: false, reason: "wallet", code: "-32603", address: fields.address, next: "/app/portfolio" });
    expect(readReturn(new URLSearchParams({ errorCode: "4001" }), "sign")).toMatchObject({ ok: false, reason: "rejected" });
  });
});
