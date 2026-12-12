import { describe, expect, it } from "vitest";
import { Errors, fail } from "@/lib/server/api";

describe("rate-limited responses", () => {
  it("send the standard Retry-After header with the seconds from the body", async () => {
    const r = fail(Errors.rateLimited(37));
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("37");
    expect((await r.json()).error.details.retryAfter).toBe(37);
  });

  it("other errors carry no Retry-After header", () => {
    expect(fail(Errors.badRequest("x")).headers.get("retry-after")).toBeNull();
    expect(fail(Errors.forbidden()).headers.get("retry-after")).toBeNull();
  });
});
