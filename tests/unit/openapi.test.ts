import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildSpec } from "../../scripts/gen-openapi";

describe("OpenAPI document", () => {
  const spec = buildSpec();
  it("is in sync with the route files (run scripts/gen-openapi.ts)", () => {
    const committed = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../src/openapi/openapi.json"), "utf8"));
    expect(committed).toEqual(JSON.parse(JSON.stringify(spec)));
  });
  it("documents every operation with a real summary", () => {
    const ops = Object.values(spec.paths).flatMap((o) => Object.values(o));
    expect(ops.length).toBeGreaterThan(60);
    for (const op of ops) expect(op.summary).not.toMatch(/^(GET|POST|PUT|PATCH|DELETE) \//);
  });
  it("marks every admin route with its permission", () => {
    for (const [p, ops] of Object.entries(spec.paths)) if (p.startsWith("/admin/")) for (const op of Object.values(ops)) expect(op["x-permission"]).toMatch(/^admin\./);
  });
});
