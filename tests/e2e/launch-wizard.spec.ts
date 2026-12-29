import { expect, test } from "@playwright/test";

// Launch wizard UI: steps, templates, modes, saved answers. Signing needs a funded Devnet wallet and a real mint,
// which is covered by scripts/curve-devnet-e2e.ts (Devnet evidence workflow), not here.

test("wizard: templates fill the form, answers survive a reload, start over clears them", async ({ page }) => {
  await page.goto("/app/launchpad/curves/new");
  await expect(page.getByTestId("cc-step-title")).toHaveText("Start");
  await expect(page.getByTestId("cc-steps").getByRole("button")).toHaveCount(6);
  await expect(page.getByText("Step 1 of 6")).toBeVisible();

  await page.getByTestId("cc-tpl-fair").click();
  await expect(page.getByTestId("cc-tpl-fair")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("cc-template-changed")).toContainText("values were changed by the template");

  await page.getByTestId("cc-mode-advanced").click();
  await expect(page.getByTestId("cc-mode-advanced")).toHaveAttribute("aria-checked", "true");

  // Token step: cannot continue without a valid mint the wallet holds.
  await page.getByTestId("cc-next").click();
  await expect(page.getByTestId("cc-step-title")).toHaveText("Token");
  await expect(page.getByTestId("cc-step-title")).toBeFocused();
  await expect(page.getByTestId("cc-next")).toBeDisabled();
  await expect(page.getByTestId("cc-preview")).toContainText("Enter a token mint");
  // A button that is off says why.
  await expect(page.getByTestId("still-needed")).toContainText("Still needed:");

  // Saved in this browser: a reload keeps the template, mode and step.
  await page.reload();
  await expect(page.getByTestId("cc-step-title")).toHaveText("Token");
  await page.getByTestId("cc-back").click();
  await expect(page.getByTestId("cc-tpl-fair")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("cc-mode-advanced")).toHaveAttribute("aria-checked", "true");

  await page.getByTestId("cc-start-over").click();
  await expect(page.getByTestId("cc-tpl-beginner")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("cc-mode-beginner")).toHaveAttribute("aria-checked", "true");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("ozran.launchWizard.v1") ?? "{}").template)).toBe("beginner");
});

test("wizard: a saved state with junk values is ignored safely", async ({ page }) => {
  await page.goto("/app/launchpad/curves/new");
  await page.evaluate(() => localStorage.setItem("ozran.launchWizard.v1", JSON.stringify({ v: 1, template: "evil", mode: "x", step: "pay", form: { curvePct: 99, lpMode: "rug" } })));
  await page.reload();
  await expect(page.getByTestId("cc-step-title")).toHaveText("Start");
  await expect(page.getByTestId("cc-tpl-beginner")).toHaveAttribute("aria-checked", "true");
});

test("wizard fits a phone screen and the steps are touch-sized", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto("/app/launchpad/curves/new");
  await expect(page.getByTestId("cc-step-title")).toHaveText("Start");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  const box = await page.getByTestId("cc-steps").getByRole("button").first().boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(40);
  await page.getByTestId("cc-tpl-community").tap();
  await expect(page.getByTestId("cc-tpl-community")).toHaveAttribute("aria-checked", "true");
  await ctx.close();
});

test("Launch Intelligence methodology page exists in every locale", async ({ page }) => {
  for (const [prefix, text] of [["", "Launch Intelligence"], ["/fa", "تحلیل لانچ"], ["/ar", "تحليل الإطلاق"], ["/zh", "发射情报"]] as const) {
    await page.goto(`${prefix}/docs/launch-intelligence`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(text);
    await expect(page.getByText(/No score|بدون امتیاز|بلا تقييم|没有评分/).first()).toBeVisible();
  }
});
