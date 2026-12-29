import { expect, test, type Page, type Route } from "@playwright/test";
import { Keypair } from "@solana/web3.js";

/**
 * What is on screen belongs to the token, the network and the interval that the page names (BUG-072, 073, 076, 077).
 * Signed out, with fixed answers in place of the chain and the providers.
 */
const addr = () => Keypair.generate().publicKey.toBase58();
const ok = (data: unknown) => ({ json: { ok: true, data } });
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

/** Answers getAccountInfo from `mints`; a mint with no entry gets an error from the network. */
async function chain(page: Page, mints: Record<string, { decimals: number; mintAuthority: string | null } | null>) {
  const answer = (b: { id: unknown; method: string; params?: unknown[] }) => {
    const base = { jsonrpc: "2.0", id: b.id };
    if (b.method !== "getAccountInfo") return { ...base, error: { code: -32000, message: "not part of this test" } };
    const m = mints[String(b.params?.[0])];
    if (m === undefined) return { ...base, error: { code: -32000, message: "the network did not answer" } };
    return { ...base, result: { context: { slot: 1 }, value: m && { lamports: 1, owner: TOKEN, executable: false, rentEpoch: 0, space: 82, data: { program: "spl-token", space: 82, parsed: { type: "mint", info: { decimals: m.decimals, supply: "1000000000", mintAuthority: m.mintAuthority, freezeAuthority: null, isInitialized: true } } } } } };
  };
  await page.route("**/api/rpc/**", (r: Route) => {
    const body = r.request().postDataJSON();
    return r.fulfill({ json: Array.isArray(body) ? body.map(answer) : answer(body) });
  });
}

test("the launch form checks the token that is in the field, and a silent network is not 'no such token'", async ({ page }) => {
  test.setTimeout(60_000);
  const good = addr(), none = addr(), silent = addr();
  const mints: Parameters<typeof chain>[1] = { [good]: { decimals: 6, mintAuthority: null }, [none]: null };
  await chain(page, mints);
  await page.goto("/en/app/launchpad/curves/new");
  const field = page.getByTestId("cc-mint"), checks = page.getByTestId("cc-mint-checks");
  await page.getByTestId("cc-next").click();
  await field.fill(good);
  await expect(checks).toBeVisible();
  // The next token gets no answer: the checks of the one before must go at once, and later the page says it could not read it.
  await field.fill(silent);
  await expect(checks).toHaveCount(0, { timeout: 1_000 });
  await expect(page.getByTestId("cc-mint-failed")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/No token mint found/)).toHaveCount(0);
  mints[silent] = { decimals: 9, mintAuthority: null };
  await page.getByTestId("cc-mint-failed").getByRole("button").click();
  await expect(checks).toBeVisible();
  await expect(page.getByTestId("cc-mint-failed")).toHaveCount(0);
  await field.fill(none);
  await expect(page.getByText(/No token mint found/)).toBeVisible();
});

test("a sale whose token could not be read shows no token amounts", async ({ page }) => {
  const sale = addr();
  await page.route("**/api/launchpad/sales?*", (r) => r.fulfill(ok({ items: [] })));
  await page.route("**/api/launchpad/activity?*", (r) => r.fulfill(ok({ items: [] })));
  await page.route("**/api/launchpad/passport?*", (r) => r.fulfill(ok({
    network: "devnet", sale, slot: 1, programId: addr(), phase: "live", state: { totalRaised: "1000000000", hardCap: "10000000000", softCap: "2000000000", startTs: 1, endTs: 9999999999, contributors: 1 },
    mint: null, vaultTokens: null, checks: [{ key: "deposit", state: "pass", weight: 1, values: { owed: "5000000000000", held: "6000000000000" } }], score: 90, grade: "A",
    concentration: { count: 1, total: "1000000000", top1Pct: 100, top10Pct: 100, hhi: 1, buckets: [1] }, topContributors: [], fingerprint: "a".repeat(64), evaluatedAt: 1,
  })));
  await page.goto(`/en/app/launchpad/verify?network=nonsense&sale=${sale}`);
  const card = page.getByTestId("integrity-passport");
  await expect(card).toBeVisible();
  await expect(card).not.toContainText(/[56](\.\d+)?T/);
});

test("the scanner follows the network in its address", async ({ page }) => {
  const a = addr(), asked: string[] = [];
  await page.route("**/api/scanner/wallet/**", (r) => {
    asked.push(new URL(r.request().url()).searchParams.get("network")!);
    return r.fulfill({ status: 502, json: { ok: false, error: { code: "UPSTREAM", message: "The Solana network did not answer" } } });
  });
  await page.goto(`/en/app/scanner/wallet?address=${a}&network=devnet`);
  await expect(page.getByText("The Solana network did not answer")).toBeVisible();
  expect(new Set(asked)).toEqual(new Set(["devnet"]));
  // What a link or the search does: the same page with another address in the bar.
  await page.evaluate((x) => window.history.pushState(null, "", `/en/app/scanner/wallet?address=${x}&network=mainnet`), a);
  await expect.poll(() => asked.at(-1)).toBe("mainnet");
  await page.goBack();
  await expect.poll(() => asked.at(-1)).toBe("devnet");
});

test("older activity that did not load says so and can be asked for again", async ({ page }) => {
  const a = addr(), sig = "5".repeat(88);
  let failing = true;
  await page.route(`**/api/scanner/wallet/${a}?*`, (r) => r.fulfill(ok({ address: a, network: "devnet", lamports: 1, sol: 1, solPriceUsd: null, solValueUsd: null, holdings: [], totalValueUsd: null, unpricedCount: 0, pricing: "devnet", nftCount: 0, nftProvider: null, activity: null })));
  const tx = (n: number) => ({ signature: `${sig.slice(0, 87)}${n}`, blockTime: 1_700_000_000 - n, success: true, feeLamports: 5000, kind: "program", solChange: 0, tokenChanges: [], programs: [] });
  await page.route(`**/api/scanner/wallet/${a}/transactions?*`, (r) => {
    if (!r.request().url().includes("before=")) return r.fulfill(ok({ items: [tx(1)], nextBefore: sig }));
    return failing ? r.fulfill({ status: 502, json: { ok: false, error: { code: "UPSTREAM", message: "The Solana network did not answer" } } }) : r.fulfill(ok({ items: [tx(2)], nextBefore: null }));
  });
  await page.goto(`/en/app/scanner/wallet?address=${a}&network=devnet`);
  await page.getByRole("tab", { name: "Activity" }).click();
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByText("The Solana network did not answer")).toBeVisible();
  await expect(page.getByTestId("wallet-tx")).toHaveCount(1);
  failing = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByTestId("wallet-tx")).toHaveCount(2);
});

test("a chart interval that fails does not leave the candles of the one before under its name", async ({ page }) => {
  const mint = "So11111111111111111111111111111111111111112";
  const token = { id: mint, chain: "solana", symbol: "SOL", name: "Solana", decimals: 9, icon: null, verified: true, priceUsd: 1, change24h: 0, source: "jupiter" };
  await page.route(`**/api/market/token/${mint}`, (r) => r.fulfill(ok({ token, pairs: [], pairsAvailable: true, links: null, timeframes: ["1h", "1d"] })));
  await page.route("**/api/market/chart/**", (r) => {
    if (!r.request().url().includes("tf=1h")) return r.fulfill({ status: 502, json: { ok: false, error: { code: "UPSTREAM_ERROR", message: "no answer" } } });
    const candles = Array.from({ length: 30 }, (_, i) => ({ time: 1_700_000_000 + i * 3600, open: 1, high: 2, low: 1, close: 2, volume: 1 }));
    return r.fulfill(ok({ provider: "geckoterminal", timeframe: "1h", candles, supported: ["1h", "1d"] }));
  });
  await page.goto(`/en/app/market/${mint}`);
  const chart = page.locator(".tv-lightweight-charts");
  await expect(chart).toHaveCount(1);
  await page.getByRole("button", { name: "1d", exact: true }).click();
  await expect(page.getByTestId("chart-retrying")).toBeVisible();
  await expect(chart).toHaveCount(0);
});
