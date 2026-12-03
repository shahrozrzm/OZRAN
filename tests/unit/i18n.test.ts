import { describe, expect, it } from "vitest";
import { checkLocales } from "../../scripts/check-i18n";

describe("locale messages", () => {
  it("every locale has the English keys, matching placeholders and valid ICU", () => {
    const { problems, total } = checkLocales();
    expect(problems).toEqual([]);
    expect(total).toBeGreaterThan(1000);
  });
});
