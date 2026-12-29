import { expect, test } from "@playwright/test";

/** The browser inside a wallet app may refuse the clipboard: the text is then copied the older way (BUG-106). */
test("the share button still copies when the browser refuses the clipboard", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { out: string[] };
    w.out = [];
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("denied"); } } });
    document.addEventListener("copy", () => { const f = document.activeElement as HTMLTextAreaElement; w.out.push(f.value.slice(f.selectionStart, f.selectionEnd)); });
  });
  await page.goto("/fa/ozran?ref=abc");
  await page.getByTestId("hub-share").click();
  await expect(page.getByTestId("hub-share")).toContainText("کپی شد");
  expect((await page.evaluate(() => (window as unknown as { out: string[] }).out)).map((u) => new URL(u).pathname)).toEqual(["/fa/ozran"]);
});
