import { beforeEach, describe, expect, it, vi } from "vitest";

/** What a browser remembers belongs to one account (BUG-063). Each `load()` is a freshly opened page. */
const store = new Map<string, string>();
let blocked = false;
const guard = <T,>(f: () => T) => { if (blocked) throw new Error("storage blocked"); return f(); };
const load = async () => { vi.resetModules(); return import("@/lib/client/account-device"); };
const DRAFT = "ozran.tokenDraft", OWNER = "ozran.walletOwner";

beforeEach(() => {
  store.clear(); blocked = false;
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => guard(() => store.get(k) ?? null),
    setItem: (k: string, v: string) => guard(() => void store.set(k, v)),
    removeItem: (k: string) => guard(() => void store.delete(k)),
  });
});

describe("the wallet follows the account", () => {
  it("does not reconnect for the next account, and does for the one that connected it", async () => {
    let d = await load();
    d.noteAccount("a"); void d.walletChosen();
    expect(d.keepWallet(false)).toBe(true);

    d = await load(); d.noteAccount("b");
    expect(await d.mayAutoConnect()).toBe(false);
    expect(d.keepWallet(false)).toBe(false);

    d = await load(); d.noteAccount("a");
    expect(await d.mayAutoConnect()).toBe(true);
    expect(d.keepWallet(false)).toBe(true);
  });
  it("waits for the server before it connects, and stays off when the server is out of reach", async () => {
    let d = await load(); store.set(OWNER, "a");
    let answer: boolean | null = null;
    const asked = d.mayAutoConnect().then((v) => (answer = v));
    await new Promise((r) => setTimeout(r, 5));
    expect(answer).toBeNull();
    d.noteAccount("a"); await asked;
    expect(answer).toBe(true);
    d = await load();
    const p = d.mayAutoConnect(); d.accountUnknown();
    expect(await p).toBe(false);
  });
  it("lets go of the wallet after signing out on the same page, also one that was just picked", async () => {
    const d = await load(); d.noteAccount("a"); void d.walletChosen();
    expect(d.noteAccount(null)).toBe(true);
    expect(d.keepWallet(false)).toBe(false);
    expect(await d.mayAutoConnect()).toBe(false);
  });
  it("a guest's wallet is not taken over by a Google account, but is by the account it belongs to", async () => {
    let d = await load(); d.noteAccount(null); void d.walletChosen();
    d = await load(); d.noteAccount("g");
    expect(d.keepWallet(false)).toBe(false);
    d = await load(); d.noteAccount("w");
    expect(d.keepWallet(true)).toBe(true);
    expect(store.get(OWNER)).toBe("w");
  });
  it("a wallet from before this rule stays for a guest or its own account only", async () => {
    let d = await load(); d.noteAccount(null);
    expect(await d.mayAutoConnect()).toBe(true);
    expect(d.keepWallet(false)).toBe(true);
    d = await load(); d.noteAccount("a");
    expect(d.keepWallet(false)).toBe(false);
    expect(d.keepWallet(true)).toBe(true);
  });
  it("a choice ends a waiting automatic attempt and wins over it", async () => {
    const d = await load(); store.set(OWNER, "a");
    const auto = d.mayAutoConnect();
    const settled = d.walletChosen();
    expect(settled).toBeInstanceOf(Promise);
    expect(await auto).toBe(false);
    await settled;
    expect(await d.mayAutoConnect()).toBe(true);
    expect(d.walletChosen()).toBeUndefined();
  });
  it("a wallet picked before the server answered belongs to whoever turns out to be signed in", async () => {
    const d = await load(); void d.walletChosen(); d.noteAccount("a");
    expect(d.keepWallet(false)).toBe(true);
    expect(store.get(OWNER)).toBe("a");
  });
  it("holds with blocked storage until the page closes", async () => {
    blocked = true;
    const d = await load(); d.noteAccount("a"); void d.walletChosen();
    expect(d.keepWallet(false)).toBe(true);
    d.noteAccount("b");
    expect(d.keepWallet(false)).toBe(false);
  });
});

describe("drafts and settings follow the account", () => {
  it("are put away for the next account and come back", async () => {
    let d = await load(); d.noteAccount("a"); store.set(DRAFT, "A");
    d = await load();
    expect(d.noteAccount("b")).toBe(true);
    expect(store.has(DRAFT)).toBe(false);
    store.set(DRAFT, "B");
    d = await load();
    expect(d.noteAccount("a")).toBe(true);
    expect(store.get(DRAFT)).toBe("A");
    d = await load(); d.noteAccount("b");
    expect(store.get(DRAFT)).toBe("B");
  });
  it("work begun as a guest is kept when signing in, and an older draft waits instead of being lost", async () => {
    let d = await load(); d.noteAccount("a"); store.set(DRAFT, "old"); d.noteAccount(null);
    store.set(DRAFT, "guest");
    d = await load(); d.noteAccount("a");
    expect(store.get(DRAFT)).toBe("guest");
    expect(store.get(`${DRAFT}~a`)).toBe("old");
  });
  it("a second tab that follows later does not move the new account's things to the old one", async () => {
    const one = await load(), two = await load();
    one.noteAccount("a"); two.noteAccount("a"); store.set(DRAFT, "A");
    one.noteAccount(null); one.noteAccount("b"); store.set(DRAFT, "B");
    expect(two.isAccountChange({ key: "ozran.account", newValue: "b" } as StorageEvent)).toBe(true);
    expect(two.noteAccount("b")).toBe(true);
    expect(store.get(DRAFT)).toBe("B");
    expect(store.get(`${DRAFT}~a`)).toBe("A");
  });
  it("the same account again changes nothing", async () => {
    let d = await load(); d.noteAccount("a"); store.set(DRAFT, "A");
    expect(d.noteAccount("a")).toBe(false);
    d = await load();
    expect(d.noteAccount("a")).toBe(false);
    expect(store.get(DRAFT)).toBe("A");
  });
  it("a deleted account leaves nothing behind", async () => {
    const d = await load(); d.noteAccount("a"); store.set(DRAFT, "A"); void d.walletChosen();
    d.forgetAccount(); d.noteAccount(null);
    expect([...store.keys()].filter((k) => k !== "ozran.account")).toEqual([]);
  });
});
