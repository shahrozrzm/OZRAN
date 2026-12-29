/** BUG-141: programs that look for forgotten secrets get a small answer and never run the app. */
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { probePath } from "@/lib/server/edge-fast";

it("answers the names such programs ask for", async () => {
  for (const p of ["/.env", "/.ENV", "/.env~", "/.env.backup1", "/api/.env", "/en/.env", "/var/www/html/.env", "/.git/config", "/.config/gcloud/x.json", "/%2Eenv", "/phpinfo.php", "/wp-admin/phpinfo.php", "/phpinfo.php.bak", "/phpinfo.php~", "/index.php/_environment"]) {
    const r = probePath(p);
    expect(r?.status, p).toBe(404);
    expect(r!.headers.get("cache-control")).toBe("no-store");
    expect(r!.headers.get("x-content-type-options")).toBe("nosniff");
  }
});

it("lets everything of the site go on to the app", () => {
  for (const p of ["/", "/fa", "/fa/app/trade", "/api/health", "/api/v1/tokens", "/.well-known/security.txt", "/_next/image", "/manifest.webmanifest", "/robots.txt", "/token/ozrn.png", "/app/market/So11111111111111111111111111111111111111112", "/fa/app/tokens/php", "/docs/v1.2", "/api/tokens/metadata/a.b.json"]) expect(probePath(p), p).toBeNull();
});

it("no page, address or file of the site has such a name", () => {
  const names = ["src/app", "public"].flatMap((d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`.slice(d.length)));
  expect(names.length).toBeGreaterThan(200);
  expect(names.filter((n) => probePath(n))).toEqual([]);
  expect(readFileSync("worker.ts", "utf8")).toContain("probePath(url.pathname)");
});
