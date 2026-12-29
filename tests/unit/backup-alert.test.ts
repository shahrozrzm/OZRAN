/** TG-2: the owner is told on Telegram when the nightly backup did not finish. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const wf = readFileSync(".github/workflows/db-backup.yml", "utf8");
/** The text of one job: from its name to the next line with the same indent. */
const job = (name: string) => new RegExp(`^  ${name}:\\n(?:(?: {3,}.*| *)\\n)+`, "m").exec(wf)![0];
const condition = (text: string) => /^ {4}if: (.+)$/m.exec(text)?.[1];

describe("the message about a failed backup", () => {
  it("says what happened, that older copies stay, and where to look", async () => {
    const { backupText } = (await import("../../scripts/backup-alert.mjs" as string)) as { backupText: (r: { result?: string; url: string; test?: boolean }) => string };
    const url = "https://github.com/o/r/actions/runs/1";
    const failed = backupText({ result: "failure", url }), stopped = backupText({ result: "cancelled", url }), test = backupText({ result: "failure", url, test: true });
    for (const t of [failed, stopped]) { expect(t).toMatch(/^🔴 OZRAN: /); expect(t).toContain("۳۰ روز"); }
    expect(stopped).not.toBe(failed);
    expect(test).toMatch(/^🔵 OZRAN: /); // a test never looks like a real failure
    for (const t of [failed, stopped, test]) expect(t.endsWith(url)).toBe(true);
  });

  it("goes out after a failed or stopped backup, not after a good one or a move to a new database", () => {
    expect(job("tell")).toMatch(/^ {4}needs: backup$/m);
    expect(condition(job("tell"))).toBe("always() && (needs.backup.result == 'failure' || needs.backup.result == 'cancelled')");
  });

  it("the test of it stops before the first step that can reach a database, and never moves one", () => {
    expect(wf).toMatch(/options: \[backup, test-alert, restore, switch\]\n\s+default: backup\n/);
    const steps = job("backup").split(/^ {6}- /m).slice(1);
    expect(steps[0]).toMatch(/^ {8}if: inputs\.mode == 'test-alert'$/m);
    expect(steps[0]).toMatch(/^ {10}exit 1$/m);
    for (const s of steps.slice(1)) expect(s).not.toMatch(/if: .*(always|cancelled)\(\)/); // no later step runs after it
    expect(condition(job("move"))).toBe("github.event_name == 'workflow_dispatch' && (inputs.mode == 'restore' || inputs.mode == 'switch')");
  });

  it("the job that tells holds no database address and no passphrase", () => {
    expect(job("tell")).not.toMatch(/DATABASE|PASSPHRASE/);
  });
});
