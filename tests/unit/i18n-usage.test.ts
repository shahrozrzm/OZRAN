import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * BUG-007 regression: scripts/check-i18n.ts compares every locale with en.json, so a key that the code uses but that
 * is missing from en.json (and so from every locale) passes it, and the page shows the raw key. This scans the code
 * for t("key") calls on translators made with useTranslations / getTranslations and checks each key exists.
 * Keys built from a template (t(`names.${k}`)) are checked up to their fixed prefix.
 */
const SRC = path.resolve(import.meta.dirname, "../../src");
type Tree = { [k: string]: string | Tree };
const en = JSON.parse(readFileSync(path.join(SRC, "messages/en.json"), "utf8")) as Tree;
const lookup = (key: string) => key.split(".").reduce<string | Tree | undefined>((o, p) => (o && typeof o === "object" ? o[p] : undefined), en);

function sourceFiles(dir: string, out: string[] = []) {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== "generated" && f !== "messages") sourceFiles(p, out); }
    else if (/\.(ts|tsx|mts)$/.test(f)) out.push(p);
  }
  return out;
}

const DEF = /(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:"([^"]*)"|\{[^}]*namespace:\s*"([^"]*)"[^}]*\}|)\s*\)/g;

function scan() {
  const missing: string[] = [];
  const badPrefix: string[] = [];
  let literal = 0;
  for (const file of sourceFiles(SRC)) {
    const src = readFileSync(file, "utf8");
    const defs = [...src.matchAll(DEF)].map((m) => ({ v: m[1], ns: m[2] ?? m[3] ?? "", at: m.index }));
    // A name can be defined more than once in a file (one per component): use the closest definition above the call.
    const nsAt = (v: string, pos: number) => { let ns: string | undefined; for (const d of defs) if (d.v === v && d.at < pos) ns = d.ns; return ns; };
    for (const v of new Set(defs.map((d) => d.v))) {
      const call = new RegExp(`(?<![\\w.])${v}(?:\\.(?:rich|raw|markup|has))?\\(\\s*(["'\`])((?:(?!\\1).)*)\\1`, "g");
      for (const m of src.matchAll(call)) {
        const ns = nsAt(v, m.index);
        if (ns === undefined) continue;
        const where = `${path.relative(SRC, file)}:${src.slice(0, m.index).split("\n").length}`;
        const key = m[2];
        if (m[1] === "`" && key.includes("${")) {
          const fixed = key.slice(0, key.indexOf("${")).replace(/\.$/, "");
          const prefix = [ns, fixed].filter(Boolean).join(".");
          if (fixed && typeof lookup(prefix) !== "object") badPrefix.push(`${where} ${prefix}`);
          continue;
        }
        literal++;
        const full = ns ? `${ns}.${key}` : key;
        if (lookup(full) === undefined) missing.push(`${where} ${full}`);
      }
    }
  }
  return { missing, badPrefix, literal };
}

describe("translation keys used in code exist in en.json", () => {
  const r = scan();

  it("finds the translator calls (the scan itself works)", () => {
    expect(r.literal).toBeGreaterThan(1000);
  });

  it("every literal key exists", () => {
    expect(r.missing).toEqual([]);
  });

  it("every template key's fixed prefix is a group of messages", () => {
    expect(r.badPrefix).toEqual([]);
  });

  it("the two keys from BUG-007 exist", () => {
    expect(typeof lookup("curves.create.fees")).toBe("string");
    expect(typeof lookup("common.description")).toBe("string");
  });
});
