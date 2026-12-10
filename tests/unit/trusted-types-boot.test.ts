import { describe, expect, it } from "vitest";
import { TRUSTED_TYPES_BOOT_SCRIPT } from "@/lib/prefs-boot";

type Policy = { createScriptURL: (u: string) => string | null };
function run(opts: { supported?: boolean; existing?: boolean } = {}) {
  const created: Record<string, Policy> = {};
  const trustedTypes = opts.supported === false ? undefined : {
    defaultPolicy: opts.existing ? {} : null,
    createPolicy: (name: string, p: Policy) => { created[name] = p; return p; },
  };
  const window = { trustedTypes };
  const location = { href: "https://ozran.example/fa/app/trade", origin: "https://ozran.example" };
  new Function("window", "location", "URL", TRUSTED_TYPES_BOOT_SCRIPT)(window, location, URL);
  return created;
}

describe("Trusted Types boot policy", () => {
  it("allows same-origin script URLs (Next.js chunks) and rejects every other origin", () => {
    const p = run().default;
    expect(p.createScriptURL("/_next/static/chunks/abc.js")).toBe("https://ozran.example/_next/static/chunks/abc.js");
    expect(p.createScriptURL("https://ozran.example/x.js")).toBe("https://ozran.example/x.js");
    expect(p.createScriptURL("https://evil.example/x.js")).toBeNull();
    expect(p.createScriptURL("//evil.example/x.js")).toBeNull();
    expect(p.createScriptURL("data:text/javascript,alert(1)")).toBeNull();
    expect(p.createScriptURL("javascript:alert(1)")).toBeNull();
  });

  it("defines no HTML or script conversion, so those sinks stay reported", () => {
    const p = run().default as unknown as Record<string, unknown>;
    expect(Object.keys(p)).toEqual(["createScriptURL"]);
  });

  it("does nothing in browsers without Trusted Types or when a default policy exists", () => {
    expect(run({ supported: false })).toEqual({});
    expect(run({ existing: true })).toEqual({});
  });
});
