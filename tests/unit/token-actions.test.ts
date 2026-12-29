import { afterEach, describe, expect, it, vi } from "vitest";
import { noteTokenAction } from "@/lib/client/token-actions";

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const refused = (status: number, message: string) => () => answer(status, { ok: false, error: { code: status === 409 ? "conflict" : "bad_request", message } });
const mint = { action: "mint_more" as const, signature: "s", amount: "5" };

/** BUG-100: the chain has minted; a history entry that fails must come back as a reason, never as an error that invites a second mint. */
describe("noteTokenAction", () => {
  afterEach(() => vi.unstubAllGlobals());
  const serve = (...steps: (() => Response)[]) => { const f = vi.fn(async () => steps.shift()!()); vi.stubGlobal("fetch", f); return f; };

  it("is silent when the server recorded it", async () => {
    const f = serve(() => answer(200, { ok: true, data: { verified: true } }));
    expect(await noteTokenAction("t", mint, 0)).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("tries once more, then returns the reason instead of throwing", async () => {
    const f = serve(refused(400, "Transaction not found yet."), refused(400, "Transaction not found yet."));
    expect(await noteTokenAction("t", mint, 0)).toBe("Transaction not found yet.");
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("counts 'already recorded' on the second try as recorded, but not on the first", async () => {
    serve(() => { throw new TypeError("Failed to fetch"); }, refused(409, "This transaction was already recorded"));
    expect(await noteTokenAction("t", mint, 0)).toBeNull();
    serve(refused(409, "This transaction was already recorded"), refused(400, "no"));
    expect(await noteTokenAction("t", mint, 0)).toBe("no");
  });
});
