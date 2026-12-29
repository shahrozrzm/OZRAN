import { readFileSync } from "node:fs";
import { globSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tokenPicture } from "@/lib/picture-hosts";
import { securityHeaders } from "@/lib/security-headers";

describe("pictures of tokens (S-6)", () => {
  const upload = `/api/uploads/${"a".repeat(32)}.png`;
  it("come from OZRAN and from known services", () => {
    for (const ok of [
      upload, `https://ozran.nova-eb45ca.workers.dev${upload}`, "https://static.datapi.jup.ag/token-icons/x.webp", "https://coin-images.coingecko.com/coins/images/1/large/a.png",
      "https://cdn.dexscreener.com/a.png", "https://arweave.net/abc", "https://ipfs.io/ipfs/Qm", "https://bafy.ipfs.dweb.link/a.png", "https://gateway.pinata.cloud/ipfs/Qm", "https://raw.githubusercontent.com/a/b/logo.png",
    ]) expect(tokenPicture(ok), ok).toBe(ok);
  });
  it("never from a server that the creator of a token may control", () => {
    for (const no of [
      null, undefined, "", "https://evil.example/a.png", "http://ipfs.io/ipfs/Qm", "https://ipfs.io.evil.example/a", "https://evilipfs.io/a", "https://me.mypinata.cloud/ipfs/Qm", "https://ipfs.io@evil.example/a",
      "//evil.example/a.png", "/\\evil.example/a.png", "javascript:alert(1)", "data:image/svg+xml,<svg/>", "https://ipfs.io:8443/x", "not an address",
    ]) expect(tokenPicture(no), String(no)).toBeNull();
  });
});

describe("scripts in HTML attributes (M-5)", () => {
  it("are refused by the enforced policy, in production and on the dev server", () => {
    for (const production of [true, false]) expect(securityHeaders(production).find((h) => h.key === "Content-Security-Policy")!.value).toMatch(/; script-src-attr 'none'$/);
  });
  it("are not used by the site itself", () => {
    const files = [...globSync("src/**/*.{ts,tsx}", { exclude: (f) => f.includes("generated") }), ...globSync("public/*.{html,js}")];
    expect(files.length).toBeGreaterThan(300);
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/\son(click|load|error|submit|change|input|focus)=["']/);
  });
});
