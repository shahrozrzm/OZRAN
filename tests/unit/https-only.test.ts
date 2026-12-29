import { describe, expect, it } from "vitest";
import { httpsOnly } from "@/lib/server/edge-fast";

describe("httpsOnly", () => {
  it("sends a visit without encryption to the same page with it", () => {
    const r = httpsOnly(new URL("http://ozran.ir/fa/app/trade?mint=x"))!;
    expect(r.status).toBe(308);
    expect(r.headers.get("location")).toBe("https://ozran.ir/fa/app/trade?mint=x");
    expect(httpsOnly(new URL("http://ozran.nova-eb45ca.workers.dev/"))?.headers.get("location")).toBe("https://ozran.nova-eb45ca.workers.dev/");
  });
  it("leaves encrypted visits and a local Worker alone", () => {
    for (const u of ["https://ozran.ir/fa", "http://localhost:8788/fa", "http://127.0.0.1:8788/api/health", "http://[::1]:8788/"]) expect(httpsOnly(new URL(u))).toBeNull();
  });
});
