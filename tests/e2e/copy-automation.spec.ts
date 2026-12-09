import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

/** Automated copy-trading (Swig): off unless the server is configured, and the API refuses to enable it then. */
test.describe("copy-trading automation", () => {
  test("API requires sign-in", async ({ request }) => {
    expect((await request.get("/api/copy-trade/automation?network=devnet")).status()).toBe(401);
  });

  test("shows the card, says it is off, and refuses to enable without server configuration", async ({ page, request, context, baseURL }) => {
    const { address } = await signIn(request, context, baseURL!);
    const st = await (await request.get("/api/copy-trade/automation?network=devnet")).json();
    expect(st.data.status).toMatchObject({ available: false, executor: null, mainnetAllowed: false });
    const mainnet = await (await request.get("/api/copy-trade/automation?network=mainnet")).json();
    expect(mainnet.data.status.available).toBe(false);
    const r = await request.post("/api/copy-trade/automation", {
      headers: { Origin: baseURL! },
      data: { network: "devnet", swigAddress: address, ownerWallet: address, maxTradeLamports: "100000000" },
    });
    expect(r.status()).toBe(403);
    await page.goto("/app/trade/copy");
    const card = page.getByTestId("copy-automation");
    await expect(card).toBeVisible();
    await expect(card.getByText("Automated buys are not switched on for this network yet.")).toBeVisible();
  });
});
