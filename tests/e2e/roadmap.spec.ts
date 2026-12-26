import { expect, test } from "@playwright/test";

test.describe("Roadmap", () => {
  test("shows 27 items with status, work done and left, dependencies, verification and docs", async ({ page }) => {
    await page.goto("/roadmap");
    await expect(page.getByRole("heading", { level: 1, name: "Roadmap" })).toBeVisible();
    await expect(page.getByTestId("roadmap-honesty")).toContainText("No external security audit has taken place yet");
    const items = page.getByTestId("roadmap-item");
    await expect(items).toHaveCount(27);
    const mainnet = page.locator('[data-key="mainnet"]');
    await expect(mainnet).toContainText("Awaiting owner approval");
    await expect(mainnet).toContainText("Independent security audit"); // dependency, by name
    await expect(mainnet.getByRole("link", { name: /MAINNET_READINESS_REPORT\.md/ })).toBeHidden(); // details start closed
    await mainnet.locator("summary").click();
    await expect(mainnet.getByRole("link", { name: /MAINNET_READINESS_REPORT\.md/ })).toHaveAttribute("href", /github\.com\/shahrozrzm\/OZRAN\/blob\/HEAD\/docs\/MAINNET_READINESS_REPORT\.md$/);
    await expect(page.locator('[data-key="backups"]')).toContainText("Partially completed");
  });

  test("filters by status with counts that match", async ({ page }) => {
    await page.goto("/roadmap");
    const chips = page.getByTestId("roadmap-filter").locator("button[data-status]");
    // Only statuses that have items get a chip.
    await expect(chips.first()).toBeVisible();
    const used = new Set(await page.getByTestId("roadmap-item").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.status)));
    await expect(chips).toHaveCount(used.size);
    await page.locator('button[data-status="awaitingAudit"]').click();
    await expect(page).toHaveURL(/status=awaitingAudit/);
    const items = page.getByTestId("roadmap-item");
    await expect(items.first()).toBeVisible();
    const n = await items.count();
    expect(n).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) await expect(items.nth(i)).toHaveAttribute("data-status", "awaitingAudit");
    await expect(page.locator('button[data-status="awaitingAudit"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('button[data-status="awaitingAudit"]')).toContainText(String(n));
    // A shared link opens filtered; unknown values fall back to everything.
    await page.goto("/roadmap?status=partial");
    await expect(items.first()).toBeVisible();
    await expect(page.locator('[data-key="backups"]')).toHaveAttribute("data-status", "partial");
    // A link to a status without items shows its chip (count 0) and the empty text.
    await page.goto("/roadmap?status=blocked");
    await expect(items).toHaveCount(0);
    await expect(page.getByText("No items with this status.")).toBeVisible();
    await expect(page.locator('button[data-status="blocked"]')).toContainText("0");
    await page.goto("/roadmap?status=<script>");
    await expect(items).toHaveCount(27);
  });

  test("filters by area, and lists releases and status changes with dates", async ({ page }) => {
    await page.goto("/roadmap");
    await expect(page.getByTestId("roadmap-areas").getByRole("button")).toHaveCount(11);
    await page.locator('button[data-area="security"]').click();
    await expect(page).toHaveURL(/area=security/);
    await expect(page.getByTestId("roadmap-item")).toHaveCount(2);
    await page.locator('button[data-status="completed"]').click();
    await expect(page.getByTestId("roadmap-item")).toHaveCount(1);
    await expect(page.getByTestId("roadmap-releases").getByRole("link", { name: "03a8fbf" })).toHaveAttribute("href", /github\.com\/shahrozrzm\/OZRAN\/commit\/03a8fbf$/);
    await expect(page.getByTestId("roadmap-history")).toContainText("Platform foundation: Completed");
  });

  test("is translated, right-to-left, and fits a phone in Persian and Arabic", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    for (const [path, h1, status] of [["/fa/roadmap", "نقشه راه", "در انتظار ممیزی"], ["/ar/roadmap", "خارطة الطريق", "بانتظار التدقيق"]]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: h1 })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(page.locator('[data-key="curveProgram"]')).toContainText(status);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
  });

  test("home page highlights include unfinished and waiting work, not only good news", async ({ page }) => {
    await page.goto("/");
    const hl = page.getByTestId("roadmap-highlights");
    await hl.scrollIntoViewIfNeeded();
    await expect(hl.getByRole("listitem")).toHaveCount(5);
    await expect(hl).toContainText("Partially completed");
    await expect(hl).toContainText("Awaiting owner approval");
  });
});
