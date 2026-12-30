/** Where a visitor starts, and what the site says about real money there (owner's order of 2026-12-27: visitors start on Mainnet). */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../stubs/render";

const net = vi.hoisted(() => ({ value: { network: "mainnet", chosen: false, known: true, setNetwork: () => {} } }));
vi.mock("@/components/providers/network-provider", () => ({ useNetwork: () => net.value }));
beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllEnvs(); });

const start = async (def: string, on: string) => {
  vi.stubEnv("NEXT_PUBLIC_DEFAULT_NETWORK", def); vi.stubEnv("NEXT_PUBLIC_ENABLE_MAINNET", on);
  return (await import("@/lib/env")).publicEnv.defaultNetwork;
};

describe("the network a new visitor starts on", () => {
  it.each([["mainnet", "true", "mainnet"], ["mainnet", "false", "devnet"], ["mainnet", "", "devnet"], ["devnet", "true", "devnet"], ["", "true", "devnet"]])(
    "default %s, Mainnet switch %s: %s", async (def, on, expected) => { expect(await start(def, on)).toBe(expected); });

  it("Mainnet says that the money is real until this device has chosen, Devnet always says it is a test", async () => {
    const { NetworkBanner } = await import("@/components/shell/network-notices");
    net.value = { ...net.value, network: "mainnet", chosen: false };
    expect(render(createElement(NetworkBanner)).cell("mainnet-banner")).toContain("uses real SOL and cannot be undone");
    net.value = { ...net.value, chosen: true };
    expect(render(createElement(NetworkBanner)).html).toBe("");
    net.value = { ...net.value, network: "devnet" };
    expect(render(createElement(NetworkBanner)).html).toContain("You are on Devnet");
  });

  it("the banner is in the page from the start, and hidden there for a device that chose already", async () => {
    const { NetworkBanner } = await import("@/components/shell/network-notices");
    net.value = { ...net.value, network: "mainnet", chosen: true, known: false };
    const html = render(createElement(NetworkBanner)).html;
    expect(html).toContain("uses real SOL and cannot be undone");
    expect(html).toContain("[[data-net]_&amp;]:hidden");
    net.value = { ...net.value, known: true };
  });

  it("pages of the launchpad program do not open on Mainnet, unless its own switch is on", async () => {
    const { LaunchpadNetworkGate } = await import("@/components/shell/network-notices");
    const page = () => render(createElement(LaunchpadNetworkGate, null, createElement("p", null, "the curves"))).html;
    net.value = { ...net.value, network: "mainnet" };
    expect(page()).not.toContain("the curves");
    expect(page()).toContain("Use the test network");
    vi.stubEnv("NEXT_PUBLIC_LAUNCHPAD_MAINNET", "true");
    expect(page()).toContain("the curves");
    vi.unstubAllEnvs();
    net.value = { ...net.value, network: "devnet" };
    expect(page()).toContain("the curves");
  });

  it("a Devnet sale is not operated from Mainnet: it names its network and offers the way there", async () => {
    const { SaleOnOtherNetwork } = await import("@/components/shell/network-notices");
    const html = render(createElement(SaleOnOtherNetwork, { network: "devnet" })).html;
    expect(html).toContain("This sale runs on Devnet");
    expect(html).toContain("<button");
    const src = readFileSync("src/components/launchpad/onchain-sale.tsx", "utf8");
    expect(src.indexOf("data.network !== network")).toBeGreaterThan(0);
    expect(src.indexOf("data.network !== network")).toBeLessThan(src.indexOf("<SaleCard "));
  });

  it("the step \"create a test token\" goes to the test network; only the step that says \"real token\" stays on Mainnet", () => {
    const src = readFileSync("src/components/overview/overview-dashboard.tsx", "utf8");
    expect(src).toContain('const real = network === "mainnet" && isServiceOpen("token-creation");');
    expect(src).toMatch(/href="\/app\/create" onClick=\{\(\) => \{ if \(!real\) setNetwork\("devnet"\); \}\}>\{t\("token\.action"\)/);
    expect(src).toContain('s.k === "token" && real ? "token.titleLive"');
  });
});
