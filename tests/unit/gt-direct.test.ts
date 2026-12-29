import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __setDirectPause, gtDirect } from "@/lib/client/gt-direct";
import { setApiErrorTranslator } from "@/lib/client/api";

/** BUG-092: a refusal without CORS headers reaches the page as "Failed to fetch" and was shown so, untried again. */
const answers: (() => Response)[] = [];
const fetchMock = vi.fn(async () => (answers.shift() ?? (() => { throw new TypeError("Failed to fetch"); }))());
beforeEach(() => { answers.length = 0; fetchMock.mockClear(); vi.stubGlobal("fetch", fetchMock); __setDirectPause(async () => {}); });
afterEach(() => { vi.unstubAllGlobals(); setApiErrorTranslator(null); });
const refused = () => { throw new TypeError("Failed to fetch"); };
const body = () => new Response(JSON.stringify({ n: 7 }));
const read = (b: unknown) => (b as { n: number }).n;

describe("gtDirect", () => {
  it("tries again after a refusal, in either form", async () => {
    answers.push(refused, () => new Response("", { status: 429 }), body);
    expect(await gtDirect("https://x", read)).toBe(7);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("gives up after three tries with the site's own message", async () => {
    setApiErrorTranslator((code, message) => `${code}: ${message}`);
    await expect(gtDirect("https://x", read)).rejects.toThrow("UPSTREAM_ERROR: geckoterminal is unavailable (rate limited)");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("does not repeat a wrong request, or one the page has left", async () => {
    answers.push(() => new Response("", { status: 404 }));
    await expect(gtDirect("https://x", read)).rejects.toThrow("HTTP 404");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const ctl = new AbortController(); ctl.abort();
    answers.push(refused);
    await expect(gtDirect("https://x", read, ctl.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
