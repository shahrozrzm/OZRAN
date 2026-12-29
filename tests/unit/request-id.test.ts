import { afterEach, describe, expect, it, vi } from "vitest";
import { requestIdFor } from "@/lib/request-id";

vi.mock("server-only", () => ({}));

describe("request id", () => {
  it("keeps a well-formed incoming id", () => {
    expect(requestIdFor("abc-123_def.456")).toBe("abc-123_def.456");
  });
  it("replaces missing, short, long or unsafe ids with a fresh UUID", () => {
    for (const bad of [null, undefined, "", "short", "x".repeat(65), "has space here", "inject\nheader", "<script>alert(1)</script>"]) {
      const id = requestIdFor(bad);
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      expect(id).not.toBe(bad);
    }
  });
});

describe("api error responses", () => {
  afterEach(() => vi.restoreAllMocks());
  it("a 500 carries the request id and logs one JSON line without the error leaking to the client", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.doMock("@/lib/server/errors", () => ({ recordError: vi.fn(async () => {}) }));
    const { fail } = await import("@/lib/server/api");
    const res = fail(new Error("db password=hunter2 exploded"), "/api/x", "req-12345678");
    expect(res.status).toBe(500);
    const body = await res.json() as { error: { code: string; message: string; requestId: string } };
    expect(body.error).toEqual({ code: "INTERNAL", message: "Unexpected server error", requestId: "req-12345678" });
    const line = JSON.parse(spy.mock.calls[0][0] as string) as Record<string, unknown>;
    expect(line).toMatchObject({ level: "error", msg: "unhandled error", requestId: "req-12345678", path: "/api/x" });
  });
});
