/** CR-10: every table with a link to an account is on exactly one of the lists that say what a deletion does with it. */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/db", () => ({ db: {} }));
const { DETACHED, KEPT, REMOVED, REMOVED_IF_PRIVATE } = await import("@/lib/server/account-deletion");

/** "Model.column" for every relation field that points to User and every plain `userId`, and which of them may be empty. */
function linksToUser() {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  return [...schema.matchAll(/^model (\w+) \{\n([\s\S]*?)^\}/gm)].flatMap(([, model, body]) => {
    const links = [...body.matchAll(/^\s+\w+\s+User(\??)\s+@relation\([^)]*fields: \[(\w+)\]/gm)].map(([, optional, column]) => ({ name: `${model}.${column}`, optional: optional === "?" }));
    const plain = /^\s+userId\s+String(\??)/m.exec(body);
    return plain && !links.some((l) => l.name === `${model}.userId`) ? [...links, { name: `${model}.userId`, optional: plain[1] === "?" }] : links;
  });
}

describe("account deletion covers every table", () => {
  const links = linksToUser();
  const name = ([t, c]: readonly [string, string]) => `${t}.${c}`;
  const listed = [...REMOVED.map(name), ...DETACHED.map(name), ...REMOVED_IF_PRIVATE.map((r) => name(r.column)), ...Object.keys(KEPT)];

  it("finds the links in the schema", () => {
    expect(links.length).toBeGreaterThan(30);
    expect(links.map((l) => l.name)).toEqual(expect.arrayContaining(["Session.userId", "FeeReceipt.userId", "Referral.referredId", "Vault.createdById", "GovVote.userId"]));
  });
  it("lists each of them once, and nothing that does not exist", () => {
    expect([...listed].sort()).toEqual(links.map((l) => l.name).sort());
  });
  it("only clears columns that may be empty", () => {
    const optional = new Set(links.filter((l) => l.optional).map((l) => l.name));
    expect(DETACHED.map(name).filter((n) => !optional.has(n))).toEqual([]);
  });
  it("gives a reason for everything that stays", () => {
    for (const reason of [...Object.values(KEPT), ...REMOVED_IF_PRIVATE.map((r) => r.stays)]) expect(reason.length).toBeGreaterThan(20);
  });
});
