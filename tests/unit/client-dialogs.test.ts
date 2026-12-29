import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";

const files = execSync("git ls-files --cached --others --exclude-standard src/components src/app src/lib/client").toString().trim().split("\n").filter((f) => /\.tsx?$/.test(f) && !f.includes("/api/"));
type Tree = { [k: string]: string | Tree };
const lookup = (key: string) => key.split(".").reduce<string | Tree | undefined>((o, p) => (o && typeof o === "object" ? o[p] : undefined), en as unknown as Tree);
/** Names of the `{values}` of an ICU message, not the texts inside its plural and select branches. */
function values(msg: string) {
  const out = new Set<string>();
  for (const m of msg.matchAll(/\{\s*(\w+)\s*(\}|,\s*(?:plural|select|selectordinal|number|date|time)\b)/g)) out.add(m[1]);
  // A branch such as `one {day}` is text: a brace that follows a branch name.
  for (const m of msg.matchAll(/(?:=\d+|zero|one|two|few|many|other|\w+)\s+\{\s*(\w+)\s*\}/g)) if (/,\s*(plural|select)/.test(msg)) out.delete(m[1]);
  return out;
}

function calls() {
  const native: string[] = [], bare: string[] = [];
  let checked = 0;
  for (const f of files) {
    const sf = ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const where = (n: ts.Node) => `${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
    /** Namespace of the nearest `const t = useTranslations("ns")` around a call; undefined for any other `t`. */
    const namespace = (name: string, from: ts.Node): string | undefined => {
      for (let s: ts.Node | undefined = from; s; s = s.parent) {
        if (!ts.isBlock(s) && !ts.isSourceFile(s)) continue;
        for (const st of s.statements) if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) {
          if (d.name.getText() !== name) continue;
          const init = d.initializer;
          return init && ts.isCallExpression(init) && init.expression.getText() === "useTranslations" ? (init.arguments[0] && ts.isStringLiteral(init.arguments[0]) ? init.arguments[0].text : "") : undefined;
        }
      }
    };
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n)) {
        const callee = n.expression.getText();
        if (/^(window|globalThis)\.(confirm|alert|prompt)$/.test(callee)) native.push(where(n));
        if (/^(confirm|alert|prompt)$/.test(callee) && !(callee === "confirm" && /const confirm = useConfirm\(\)/.test(sf.text) && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0]))) native.push(where(n));
        const key = n.arguments[0];
        if (ts.isIdentifier(n.expression) && key && ts.isStringLiteral(key)) {
          const ns = namespace(callee, n);
          const msg = ns === undefined ? undefined : lookup(ns ? `${ns}.${key.text}` : key.text);
          if (typeof msg === "string") {
            checked++;
            const given = n.arguments[1];
            const need = [...values(msg)];
            const names = !given ? [] : ts.isObjectLiteralExpression(given) && !given.properties.some(ts.isSpreadAssignment) ? given.properties.map((p) => p.name!.getText().replace(/["']/g, "")) : null;
            const missing = names ? need.filter((v) => !names.includes(v)) : [];
            if (missing.length) bare.push(`${where(n)} ${ns}.${key.text} lacks {${missing.join("}, {")}}`);
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return { native, bare, checked };
}

describe("dialogs and texts in the browser code", () => {
  const r = calls();
  it("asks with the site's own dialog, never the browser's (BUG-098: wallet browsers answer 'no' without showing it)", () => {
    expect(r.native).toEqual([]);
  });
  it("gives every text the values it names (BUG-104)", () => {
    expect(r.checked).toBeGreaterThan(3000);
    expect(r.bare).toEqual([]);
  });
});
