/**
 * CR-15: each Mainnet service opens on its own, and none is open unless the deployment names it. What a person already has
 * (orders, vaults) stays in reach while the service is closed.
 */
import { createElement, type ReactNode } from "react";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
// @ts-expect-error plain ESM script without type declarations
import { resolveServices, SERVICES } from "../../scripts/resolve-mainnet-flags.mjs";
import { render } from "../stubs/render";

const WALLET = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", SOL = "So11111111111111111111111111111111111111112";
/** Set by whatever a route does after its gate: the request got through. */
const through = vi.hoisted(() => ({ calls: [] as string[] }));
const beyond = (name: string) => vi.fn(async () => { through.calls.push(name); throw new Error("past the gate"); });
vi.mock("@/lib/server/session", () => ({ getSession: vi.fn(async () => null), requireActiveUser: vi.fn(async () => ({ user: { id: "u" } })), requireUser: vi.fn(async () => ({ user: { id: "u" } })) }));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
vi.mock("@/lib/ops/emergency", () => ({ assertNotPaused: vi.fn(async () => {}) }));
vi.mock("@/lib/server/errors", () => ({ recordError: vi.fn(async () => {}) }));
vi.mock("@/lib/server/db", () => ({ db: { wallet: { findFirst: beyond("wallet") }, userSettings: { findUnique: beyond("settings") } } }));
vi.mock("@/lib/trade/jupiter", () => ({ jupQuote: beyond("quote"), jupSwapTransaction: beyond("swap"), triggerCreate: beyond("limit"), triggerExecute: beyond("limit-execute"), recurringCreate: beyond("dca"), recurringExecute: beyond("dca-execute") }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children), useRouter: () => ({}), usePathname: () => "/" }));
vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ user: null, refresh: () => {} }), useWalletSignIn: () => ({ run: async () => false, busy: false }) }));
vi.mock("@/components/shell/wallet-button", () => ({ WalletButton: () => null, useWalletSignIn: () => ({ run: async () => false, busy: false }) }));

beforeAll(() => { vi.stubEnv("NEXT_PUBLIC_ENABLE_MAINNET", "true"); vi.stubEnv("NEXT_PUBLIC_DEFAULT_NETWORK", "mainnet"); });
const open = (names: string) => { vi.stubEnv("NEXT_PUBLIC_MAINNET_SERVICES", names); };
afterEach(() => { open(""); through.calls = []; });

describe("which services are open", () => {
  it("none by default, then exactly the named ones; Devnet always", async () => {
    const { isServiceOpen, MAINNET_SERVICES, openMainnetServices } = await import("@/lib/mainnet-services");
    expect(SERVICES).toEqual([...MAINNET_SERVICES]);
    expect(openMainnetServices()).toEqual([]);
    open("token-creation, vaults,everything");
    expect(openMainnetServices()).toEqual(["token-creation", "vaults"]);
    expect(isServiceOpen("swaps")).toBe(false);
    expect(isServiceOpen("swaps", "devnet")).toBe(true);
  });

  it("the deployment refuses unknown names and ignores the list while Mainnet is off", () => {
    expect(resolveServices(undefined, true)).toEqual({ value: [], ignored: false });
    expect(resolveServices(" Swaps ,token-creation,swaps", true).value).toEqual(["token-creation", "swaps"]);
    for (const bad of ["all", "true", "token creation", "swap", "swaps;rm"]) expect(() => resolveServices(bad, true)).toThrow(/unknown name/);
    expect(() => resolveServices("copy-following", true)).toThrow(/without swaps/);
    // Switching Mainnet off must always work, whatever the list says.
    expect(resolveServices("swaps,nonsense", false)).toEqual({ value: [], ignored: true });
    const run = (env: Record<string, string>) => execFileSync("node", ["scripts/resolve-mainnet-flags.mjs"], { env: { PATH: process.env.PATH ?? "", ...env } as unknown as NodeJS.ProcessEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    expect(run({ RAW_ENABLE_MAINNET: "true" })).toMatch(/^export NEXT_PUBLIC_MAINNET_SERVICES=$/m);
    expect(run({ RAW_ENABLE_MAINNET: "true", RAW_MAINNET_SERVICES: "vaults,swaps" })).toMatch(/^export NEXT_PUBLIC_MAINNET_SERVICES=swaps,vaults$/m);
    expect(run({ RAW_ENABLE_MAINNET: "false", RAW_MAINNET_SERVICES: "swaps" })).toMatch(/^export NEXT_PUBLIC_MAINNET_SERVICES=$/m);
  });

  it("the deploy workflow passes the variable on without a fallback", () => {
    const wf = readFileSync(".github/workflows/deploy-cloudflare.yml", "utf8");
    expect(wf).toMatch(/RAW_MAINNET_SERVICES: \$\{\{ vars\.MAINNET_SERVICES \}\}/);
    expect(wf).not.toMatch(/^\s*NEXT_PUBLIC_MAINNET_SERVICES:/m);
  });
});

describe("server", () => {
  const post = async (route: { POST: (r: NextRequest, c: never) => Promise<Response> }, body: object) => {
    const res = await route.POST(new NextRequest("http://localhost/api/x", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({}) } as never);
    return { status: res.status, code: (await res.json()).error?.code as string | undefined };
  };
  const order = { wallet: WALLET, inputMint: USDC, outputMint: SOL };
  const token = { network: "mainnet", program: "SPL_TOKEN", wallet: WALLET, mint: USDC, name: "T", symbol: "T", decimals: 6, supply: "1000000", revokeMint: false, revokeFreeze: false, immutableMeta: false, mainnetAcknowledged: true };
  const follow = { address: WALLET, network: "mainnet", label: "x", sizing: "fixed", fixedLamports: "1000000", ratioBps: 100, maxLamports: "1000000", slippageBps: 100, copySells: true, enabled: true };
  const vault = { action: "create", network: "mainnet", creator: WALLET, createKey: USDC, members: [WALLET], threshold: 1 };
  /** Signed by nobody: past the gate the route says so (400), before it the service is closed (403). */
  const relay = (kind: string) => ({ signedTransaction: "A".repeat(200), requestId: "r", kind });
  const cases = {
    "token-creation": [() => import("@/app/api/tokens/prepare/route"), token],
    swaps: [() => import("@/app/api/trade/swap/route"), { ...order, amount: "1000000", slippageBps: 50 }],
    "limit-orders": [() => import("@/app/api/trade/limit/create/route"), { ...order, makingAmount: "1000000", takingAmount: "1000000" }],
    "recurring-buys": [() => import("@/app/api/trade/dca/create/route"), { ...order, inAmount: "200000000", numberOfOrders: 2, intervalSec: 86_400 }],
    vaults: [() => import("@/app/api/vaults/build/route"), vault],
    "copy-following": [() => import("@/app/api/copy-trade/follows/route"), follow],
  } as const;

  it.each(Object.keys(cases) as (keyof typeof cases)[])("%s is refused until it is named, whatever else is open", async (service) => {
    const [load, body] = cases[service];
    const route = (await load()) as never;
    open(SERVICES.filter((s: string) => s !== service).join(","));
    expect(await post(route, body)).toEqual({ status: 403, code: "SERVICE_CLOSED" });
    expect(through.calls).toEqual([]);
    open(service);
    await post(route, body);
    expect(through.calls).toHaveLength(1);
  });

  it("keeps the way out: cancelling an order, and voting on or executing a vault's payment", async () => {
    for (const [kind, load] of [["limit", () => import("@/app/api/trade/limit/execute/route")], ["dca", () => import("@/app/api/trade/dca/execute/route")]] as const) {
      const route = (await load()) as never;
      expect(await post(route, relay("create")), kind).toEqual({ status: 403, code: "SERVICE_CLOSED" });
      expect((await post(route, relay("cancel"))).code, kind).toBe("BAD_REQUEST");
    }
    const build = (await import("@/app/api/vaults/build/route")) as never;
    for (const action of ["approve", "execute"]) await post(build, { action, network: "mainnet", multisig: USDC, member: WALLET, index: "1" });
    expect(through.calls).toEqual(["wallet", "wallet"]);
  });
});

describe("forms", () => {
  const show = async (load: () => Promise<Record<string, unknown>>, name: string, props: object = {}) => {
    const { NetworkProvider } = await import("@/components/providers/network-provider");
    const Component = (await load())[name] as (p: object) => ReactNode;
    return render(createElement(NetworkProvider, null, createElement(Component, props)));
  };
  it("a closed service shows why instead of its form; the list of orders stays", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); // the wallet adapter's note about its missing provider
    const swap = () => show(() => import("@/components/trade/swap-panel"), "SwapPanel", { link: new URLSearchParams() });
    const limit = () => show(() => import("@/components/trade/limit-panel"), "LimitPanel");
    const dca = () => show(() => import("@/components/trade/dca-panel"), "DcaPanel");
    for (const form of [swap, limit, dca]) expect((await form()).cell("mainnet-closed")).toContain("Not open on Mainnet yet");
    expect((await swap()).html).not.toContain("mode-pool");
    expect((await limit()).html).not.toContain("lo-amt");
    expect((await limit()).html).toContain(">Orders</");
    expect((await dca()).html).not.toContain("dca-amount");
    open("swaps,limit-orders,recurring-buys");
    expect((await swap()).html).toContain("mode-pool");
    expect((await limit()).html).toContain("lo-amt");
    expect((await dca()).html).toContain("dca-amount");
    for (const form of [swap, limit, dca]) expect((await form()).cell("mainnet-closed")).toBeUndefined();
  });
});
