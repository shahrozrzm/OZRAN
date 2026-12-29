import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";
import { AUTH_NAMESPACES, SHELL_NAMESPACES, SITE_NAMESPACES, TOKEN_PAGE_NAMESPACES, appMessages, pickMessages } from "@/i18n/client-messages";
import en from "@/messages/en.json";

const ROOT = process.cwd();
const LOCALE_DIR = join(ROOT, "src/app/[locale]");

function resolve(spec: string, from: string): string | null {
  const base = spec.startsWith("@/") ? join(ROOT, "src", spec.slice(2)) : spec.startsWith(".") ? normalize(join(dirname(from), spec)) : null;
  if (!base) return null;
  for (const c of [`${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts"), base]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

/** Namespaces passed to useTranslations() by every file that runs in the browser, reachable from the entry files. */
function clientNamespaces(entries: string[]) {
  const seen = new Set<string>();
  const stack = entries.map((f) => [f, false] as [string, boolean]);
  const ns = new Set<string>();
  const rootUsers: string[] = [];
  while (stack.length) {
    const [file, parentClient] = stack.pop()!;
    const src = readFileSync(file, "utf8");
    const client = parentClient || /^\s*["']use client["']/.test(src);
    const key = `${file}|${client}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const m of src.matchAll(/(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gs)) {
      const r = resolve(m[1] ?? m[2], file);
      if (r) stack.push([r, client]);
    }
    if (client) {
      for (const m of src.matchAll(/useTranslations\(\s*["']([\w.]+)["']/g)) ns.add(m[1]);
      if (/useTranslations\(\s*\)/.test(src)) rootUsers.push(file);
    }
  }
  return { ns, rootUsers };
}

const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
});

/** True when `ns` (e.g. "landing.trust") is covered by one of the listed paths ("landing"). */
const covered = (ns: string, list: readonly string[]) => list.some((p) => ns === p || ns.startsWith(`${p}.`));

describe("client message subsets", () => {
  it.each([
    ["shell (root layout, error and not-found pages)", [join(LOCALE_DIR, "layout.tsx"), join(LOCALE_DIR, "error.tsx"), join(LOCALE_DIR, "not-found.tsx"), ...files(join(LOCALE_DIR, "[...rest]"))], SHELL_NAMESPACES],
    ["public site", files(join(LOCALE_DIR, "(site)")), SITE_NAMESPACES],
    ["public token pages", files(join(LOCALE_DIR, "(tokens)")), TOKEN_PAGE_NAMESPACES],
    ["sign-in pages", files(join(LOCALE_DIR, "auth")), AUTH_NAMESPACES],
  ] as const)("%s: every namespace a client component uses is sent", (_name, entries, list) => {
    const { ns, rootUsers } = clientNamespaces([...entries]);
    expect(rootUsers, "a client component reads messages without a namespace; it needs all messages").toEqual([]);
    expect([...ns].filter((n) => !covered(n, list))).toEqual([]);
  });

  it("the signed-in app gets every namespace except server-only texts", () => {
    const { ns } = clientNamespaces(files(join(LOCALE_DIR, "app")));
    const sent = Object.keys(appMessages(en as Record<string, unknown>));
    expect([...ns].filter((n) => !covered(n, sent))).toEqual([]);
    expect(sent).not.toContain("site");
  });

  it("every listed path exists in the English messages", () => {
    for (const p of new Set([...SHELL_NAMESPACES, ...SITE_NAMESPACES, ...TOKEN_PAGE_NAMESPACES, ...AUTH_NAMESPACES])) {
      expect(Object.keys(pickMessages(en as Record<string, unknown>, [p])), p).not.toHaveLength(0);
    }
  });

  it("pickMessages copies nested paths only", () => {
    expect(pickMessages({ a: { b: 1, c: 2 }, d: 3 }, ["a.b", "d", "x.y"])).toEqual({ a: { b: 1 }, d: 3 });
  });
});
