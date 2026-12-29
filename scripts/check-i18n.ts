/**
 * Verifies every locale has exactly the English keys, the same ICU placeholders, no empty strings,
 * messages that parse as ICU (literal braces must be quoted: '{ … }'), and no keys containing "."
 * (next-intl treats dots as nesting). Exits non-zero on any problem.
 * Usage: npx tsx scripts/check-i18n.ts [--report-untranslated]
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "@formatjs/icu-messageformat-parser";

const DIR = path.resolve(import.meta.dirname, "../src/messages");
const LOCALES = ["zh", "es", "ar", "fa", "ru", "fr"];
type Tree = { [k: string]: string | Tree };

export function flatten(t: Tree, prefix = "", out: Record<string, string> = {}) {
  for (const [k, v] of Object.entries(t)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[key] = v; else flatten(v, key, out);
  }
  return out;
}
// ICU arguments only: `{name}` or `{name, plural|select|number…`. Plural branch
// text such as `{One wallet}` is message text, not an argument.
const placeholders = (s: string) =>
  [...new Set([...s.matchAll(/\{\s*(\w+)\s*(?=[,}])/g)].map((m) => m[1]))].sort().join(",");
const parseError = (s: string) => { try { parse(s); return null; } catch (e) { return (e as Error).message; } };
const load = (l: string) => JSON.parse(readFileSync(path.join(DIR, `${l}.json`), "utf8")) as Tree;

export function checkLocales() {
  const problems: string[] = [];
  const untranslated: Record<string, number> = {};
  const enTree = load("en");
  const en = flatten(enTree);
  const walkKeys = (t: Tree, p = "") => { for (const [k, v] of Object.entries(t)) { if (k.includes(".")) problems.push(`en: key with "." at ${p}${k}`); if (typeof v !== "string") walkKeys(v, `${p}${k}.`); } };
  walkKeys(enTree);
  for (const [k, v] of Object.entries(en)) { const err = parseError(v); if (err) problems.push(`en: invalid ICU at ${k} (${err})`); }
  for (const l of LOCALES) {
    const m = flatten(load(l));
    for (const k of Object.keys(en)) {
      if (!(k in m)) { problems.push(`${l}: missing ${k}`); continue; }
      if (!m[k].trim()) problems.push(`${l}: empty ${k}`);
      const err = parseError(m[k]); if (err) problems.push(`${l}: invalid ICU at ${k} (${err})`);
      if (placeholders(m[k]) !== placeholders(en[k])) problems.push(`${l}: placeholders differ at ${k} (${placeholders(en[k])} vs ${placeholders(m[k])})`);
      if (m[k] === en[k] && /[a-z]{4}/i.test(en[k])) untranslated[l] = (untranslated[l] ?? 0) + 1;
    }
    for (const k of Object.keys(m)) if (!(k in en)) problems.push(`${l}: extra ${k}`);
  }
  return { problems, untranslated, total: Object.keys(en).length };
}

if (process.argv[1]?.endsWith("check-i18n.ts")) {
  const { problems, untranslated, total } = checkLocales();
  for (const p of problems.slice(0, 50)) console.error(p);
  console.log(`${total} keys; ${problems.length} problems; identical-to-English: ${JSON.stringify(untranslated)}`);
  process.exit(problems.length ? 1 : 0);
}
