import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import en from "@/messages/en.json";

type T = ((key: string, values?: Record<string, unknown>) => string) & { has: () => boolean };
vi.mock("next-intl", () => ({
  useTranslations: () => Object.assign((key: string, v: Record<string, unknown> = {}) => ((en.errors.api as Record<string, unknown>)[key] as string).replace(/\{(\w+)\}/g, (_, k: string) => String(v[k])), { has: () => true }) as T,
}));
// The effect that registers the translator, run at once: there is no page here.
vi.mock("react", async (real) => ({ ...(await real<typeof import("react")>()), useLayoutEffect: (f: () => void) => { f(); } }));
const translate = vi.fn();
vi.mock("@/lib/client/api", () => ({ setApiErrorTranslator: (f: unknown) => { if (f) translate.mockImplementation(f as () => string); } }));

/** BUG-120: what Jupiter answers was shown in English to everybody. The messages are the ones its Mainnet API gave on 2026-12-27. */
describe("refusals of Jupiter", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { ApiErrorLocalizer } = await import("@/components/providers/api-error-localizer");
  renderToStaticMarkup(createElement(ApiErrorLocalizer));
  it.each([
    ["Invalid create order request: Order size must be at least 5 USD, received: 0.09997701919393958", /smallest order Jupiter accepts is \$5\. /],
    ["Each order valued at 10.00 USDC, minimum is 50.00 USDC", /smallest order Jupiter accepts is \$50\. /],
    ["The token 9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM is not tradable", /found no market/],
    ["Could not find any route", /found no market/],
    ["HTTP 400", /did not accept this request/],
  ])("%s", (message, want) => expect(translate("UPSTREAM_REJECTED", message, { provider: "jupiter" }, 422)).toMatch(want));
});
