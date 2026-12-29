import { describe, expect, it } from "vitest";
import bs58 from "bs58";
import { isSignature, zSignature } from "@/lib/server/validators";

describe("transaction signature validation", () => {
  const real = "3KMJyhPXnp8k9zE1zvrv4DTSSqzXhsz3oUiGH96C4DFgqn6Zn9Ge8yoSCscgCBFKAGKHMUP2QodhuztEFqWaTqv2"; // Devnet evidence (curve A migration)
  it("accepts a real 64-byte signature", () => {
    expect(isSignature(real)).toBe(true);
    expect(zSignature.safeParse(real).success).toBe(true);
  });
  it("refuses base58 of the wrong length (was passed to the RPC and came back as a 502)", () => {
    expect(isSignature("x".repeat(88))).toBe(false);
    expect(isSignature(bs58.encode(new Uint8Array(63).fill(7)))).toBe(false);
    expect(isSignature(bs58.encode(new Uint8Array(65).fill(7)))).toBe(false);
    expect(isSignature(bs58.encode(new Uint8Array(64).fill(7)))).toBe(true);
  });
  it("refuses non-base58 characters", () => {
    expect(isSignature("0".repeat(88))).toBe(false);
    expect(isSignature(real.slice(0, -1) + "l")).toBe(false);
  });
});
