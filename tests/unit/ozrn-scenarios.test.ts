import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { run } from "../../scripts/ozrn-scenarios";

describe("$OZRN tokenomics scenarios", () => {
  it("every candidate passes the simulator's validation and the committed doc is up to date", () => {
    const out = run();
    const doc = readFileSync("docs/OZRN_TOKENOMICS_SCENARIOS.md", "utf8");
    expect(doc).toContain(out);
    expect(doc).toContain("SCENARIOS ONLY");
  });
  it("the insider-heavy counter-example is flagged", () => {
    const s3 = run().split("### S3")[1];
    expect(s3).toContain("highConcentration");
    expect(s3).toContain("insiderDrain");
  });
});
