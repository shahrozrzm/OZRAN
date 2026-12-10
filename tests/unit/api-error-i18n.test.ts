import { afterEach, describe, expect, it, vi } from "vitest";
import { api, setApiErrorTranslator, ClientApiError } from "@/lib/client/api";

const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

describe("api() error localisation", () => {
  afterEach(() => { setApiErrorTranslator(null); vi.unstubAllGlobals(); });

  it("keeps the server message when no translator is registered", async () => {
    vi.stubGlobal("fetch", reply(404, { ok: false, error: { code: "NOT_FOUND", message: "Project not found", details: { resource: "Project" } } }));
    await expect(api("/x")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND", message: "Project not found" });
  });

  it("passes code, message, details and status to the translator and uses its text", async () => {
    vi.stubGlobal("fetch", reply(404, { ok: false, error: { code: "NOT_FOUND", message: "Project not found", details: { resource: "Project" } } }));
    const tr = vi.fn((code: string, _m: string, d: unknown) => (code === "NOT_FOUND" ? `${(d as { resource: string }).resource} پیدا نشد` : undefined));
    setApiErrorTranslator(tr);
    const err = (await api("/x").catch((e: unknown) => e)) as ClientApiError;
    expect(err).toBeInstanceOf(ClientApiError);
    expect(err.message).toBe("Project پیدا نشد");
    expect(err.details).toEqual({ resource: "Project" });
    expect(tr).toHaveBeenCalledWith("NOT_FOUND", "Project not found", { resource: "Project" }, 404);
  });

  it("falls back to the server message when the translator returns undefined or throws", async () => {
    vi.stubGlobal("fetch", reply(400, { ok: false, error: { code: "BAD_REQUEST", message: "Symbol too long" } }));
    setApiErrorTranslator(() => undefined);
    await expect(api("/x")).rejects.toMatchObject({ message: "Symbol too long" });
    setApiErrorTranslator(() => { throw new Error("boom"); });
    await expect(api("/x")).rejects.toMatchObject({ message: "Symbol too long" });
  });

  it("turns a failed fetch into a NETWORK error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(api("/x")).rejects.toMatchObject({ status: 0, code: "NETWORK" });
  });
});
