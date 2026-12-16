import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/db", () => ({ db: {} }));

const { webhookUrlProblem, webhookSecret, signPayload, BACKOFF_MS } = await import("@/lib/server/webhooks");
const { parseReferralCode } = await import("@/lib/referral-code");
const { newApiKey, hashApiKey } = await import("@/lib/server/api-keys");

describe("webhook URL policy (SSRF)", () => {
  it("accepts a public https host", () => {
    expect(webhookUrlProblem("https://hooks.example.org/ozran")).toBeNull();
    expect(webhookUrlProblem("https://api.my-app.io:443/x?y=1")).toBeNull();
  });
  it.each([
    ["http://hooks.example.org/x", "https"],
    ["https://user:pass@hooks.example.org/x", "credentials"],
    ["https://hooks.example.org:8443/x", "port"],
    ["https://127.0.0.1/x", "IP"],
    ["https://0x7f.0.0.1/x", "IP"],
    ["https://[::1]/x", "IP"],
    ["https://169.254.169.254/latest/meta-data", "IP"],
    ["https://localhost/x", "Local"],
    ["https://db.internal/x", "Local"],
    ["https://printer.local/x", "Local"],
    ["https://intranet/x", "Local"],
    ["not a url", "valid"],
  ])("refuses %s", (url, why) => {
    expect(webhookUrlProblem(url)).toMatch(new RegExp(why, "i"));
  });
});

describe("webhook signing", () => {
  it("derives a stable secret per endpoint and version, and rotation changes it", () => {
    const a = webhookSecret("ep1", 1, "s3cret");
    expect(a).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    expect(webhookSecret("ep1", 1, "s3cret")).toBe(a);
    expect(webhookSecret("ep1", 2, "s3cret")).not.toBe(a);
    expect(webhookSecret("ep2", 1, "s3cret")).not.toBe(a);
  });
  it("signs t.body so a receiver can verify it", () => {
    const secret = webhookSecret("ep1", 1, "s3cret");
    const body = JSON.stringify({ id: "evt_1", type: "token.created" });
    const header = signPayload(secret, body, 1_700_000_000);
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header)!;
    expect(v1).toBe(createHmac("sha256", secret).update(`${t}.${body}`).digest("hex"));
    expect(signPayload(secret, body + " ", 1_700_000_000)).not.toBe(header);
  });
  it("retries six times over about 15 hours", () => {
    expect(BACKOFF_MS).toHaveLength(6);
    expect(BACKOFF_MS.reduce((a, b) => a + b, 0) / 3_600_000).toBeCloseTo(14.6, 1);
  });
});

describe("API key format", () => {
  it("is ozr_ + 43 base64url chars, stored only as a hash", () => {
    const k = newApiKey();
    expect(k.key).toMatch(/^ozr_[A-Za-z0-9_-]{43}$/);
    expect(k.prefix).toBe(k.key.slice(0, 10));
    expect(k.keyHash).toBe(hashApiKey(k.key));
    expect(k.keyHash).not.toContain(k.key.slice(4));
    expect(newApiKey().key).not.toBe(k.key);
  });
});

describe("referral codes", () => {
  it("accepts 8 characters from the unambiguous alphabet, case-insensitively", () => {
    expect(parseReferralCode("ab3k7mqz")).toBe("AB3K7MQZ");
    expect(parseReferralCode(" AB3K7MQZ ")).toBe("AB3K7MQZ");
  });
  it.each([null, "", "AB3K7MQ", "AB3K7MQZZ", "AB0K7MQZ", "ABIK7MQZ", "<script>", "AB3K-MQZ"])("rejects %s", (v) => {
    expect(parseReferralCode(v)).toBeNull();
  });
});
