/**
 * The per-address challenge limit must not let one client lock another out: it counts per (IP, address), so a
 * flood from one IP for a victim's address leaves the victim's own IP free to sign in.
 */
import { existsSync, readFileSync } from "node:fs";
import { Keypair } from "@solana/web3.js";
import { afterAll, describe, expect, it } from "vitest";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("wallet challenge rate limit", async () => {
  const { db } = await import("@/lib/server/db");
  const rl = await import("@/lib/server/rate-limit");
  const { POST } = await import("@/app/api/auth/wallet/challenge/route");
  const address = Keypair.generate().publicKey.toBase58();
  afterAll(async () => {
    rl.__resetRateLimits();
    await db.walletSignature.deleteMany({ where: { address } });
  });

  const call = (ip: string) =>
    POST(new Request("http://localhost/api/auth/wallet/challenge", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({ address }),
    }) as never, { params: Promise.resolve({}) } as never).then((r: Response) => r.status);

  it("a flood from one IP does not block the owner's IP", async () => {
    const attacker: number[] = [];
    for (let i = 0; i < 11; i++) attacker.push(await call("203.0.113.7"));
    expect(attacker.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(attacker[10]).toBe(429);
    expect(await call("198.51.100.9")).toBe(200);
  });
});
