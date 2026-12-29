/** BUG-040: one account deleted between reading the readers and writing to them made the news reach nobody. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const d = vi.hoisted(() => ({ findMany: vi.fn(), createMany: vi.fn() }));
vi.mock("@/lib/server/db", () => ({ db: { user: { findMany: d.findMany }, notification: { createMany: d.createMany } } }));
import { notifyNews } from "@/lib/server/news";

const news = { key: "announcement" as const, href: "/x", data: {} };
const gone = Object.assign(new Error("Foreign key constraint violated"), { code: "P2003" });
beforeEach(() => { d.findMany.mockReset(); d.createMany.mockReset(); vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("news to every reader", () => {
  it("reads the list again when a reader's account has just been deleted", async () => {
    d.findMany.mockResolvedValueOnce([{ id: "a" }, { id: "deleted" }]).mockResolvedValueOnce([{ id: "a" }]);
    d.createMany.mockRejectedValueOnce(gone).mockResolvedValueOnce({ count: 1 });
    expect(await notifyNews(news)).toBe(1);
    expect(d.createMany.mock.calls[1][0].data.map((x: { userId: string }) => x.userId)).toEqual(["a"]);
  });
  it("gives up after three tries, and does not repeat any other error", async () => {
    d.findMany.mockResolvedValue([{ id: "a" }]);
    d.createMany.mockRejectedValue(gone);
    expect(await notifyNews(news)).toBe(0);
    expect(d.createMany).toHaveBeenCalledTimes(3);
    d.createMany.mockReset().mockRejectedValue(new Error("connection lost"));
    expect(await notifyNews(news)).toBe(0);
    expect(d.createMany).toHaveBeenCalledTimes(1);
  });
});
