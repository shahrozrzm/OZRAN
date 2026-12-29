import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** BUG-090 and BUG-091: what a person must know before the wallet opens. */
const s = vi.hoisted(() => ({ wallet: null as string | null, name: "Phantom", user: null as { wallets: { address: string }[] } | null }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
vi.mock("@solana/wallet-adapter-react", () => ({ useWallet: () => ({ publicKey: s.wallet ? { toBase58: () => s.wallet } : null, wallet: { adapter: { name: s.name } } }) }));
vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ user: s.user }) }));
vi.mock("@/components/shell/wallet-button", () => ({ useWalletSignIn: () => ({ run: vi.fn(), busy: false }) }));

const html = async (p: { network: "devnet" | "mainnet"; history?: boolean }) => renderToStaticMarkup(createElement((await import("@/components/shell/signing-notes")).SigningNotes, p));

describe("SigningNotes", () => {
  beforeEach(() => { s.wallet = "W1"; s.name = "Phantom"; s.user = null; });
  it("reminds a Phantom user of Testnet Mode on Devnet only", async () => {
    expect(await html({ network: "devnet" })).toContain("phantomDevnet");
    expect(await html({ network: "mainnet" })).toBe("");
    s.name = "Solflare";
    expect(await html({ network: "devnet" })).toBe("");
  });
  it("says that a trade of an unlinked wallet will be missing in the history, and offers to link it", async () => {
    s.user = { wallets: [{ address: "W2" }] };
    const out = await html({ network: "mainnet", history: true });
    expect(out).toContain("unlinkedTrade");
    expect(out).toContain("linkThis");
    s.user = { wallets: [{ address: "W1" }] };
    expect(await html({ network: "mainnet", history: true })).toBe("");
  });
  it("says nothing without a wallet, or about history to someone without an account", async () => {
    expect(await html({ network: "mainnet", history: true })).toBe("");
    s.wallet = null;
    expect(await html({ network: "devnet", history: true })).toBe("");
  });
});
