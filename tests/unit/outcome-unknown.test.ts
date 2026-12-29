import { describe, expect, it } from "vitest";
import { ClientApiError } from "@/lib/client/api";
import { outcomeUnknown, TX_UNCONFIRMED } from "@/lib/client/tx-errors";

/** BUG-105: after signing, only an answer that says "it did not happen" may leave the form ready for another try. */
describe("outcomeUnknown", () => {
  it("is true when it may have happened", () => {
    expect(outcomeUnknown(new Error(TX_UNCONFIRMED))).toBe(true);
    expect(outcomeUnknown(new ClientApiError(0, "NETWORK", "x"))).toBe(true);
    expect(outcomeUnknown(new ClientApiError(502, "UPSTREAM_ERROR", "x"))).toBe(true);
  });
  it("is false when it did not", () => {
    for (const m of ["TX_FAILED", "TX_EXPIRED", "User rejected the request."]) expect(outcomeUnknown(new Error(m))).toBe(false);
    expect(outcomeUnknown(new ClientApiError(400, "BAD_REQUEST", "x"))).toBe(false);
    expect(outcomeUnknown(null)).toBe(false);
  });
});
