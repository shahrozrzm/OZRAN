/** BUG-058: a vault transfer to an address that is not a wallet would lose the funds. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";
import { NextRequest } from "next/server";
import { badRecipient, SQUADS_PROGRAM_ID } from "@/lib/solana/squads";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@/lib/solana/constants";

const key = () => Keypair.generate().publicKey.toBase58();
const member = key(), multisig = key(), SYSTEM = "11111111111111111111111111111111";
const chain = vi.hoisted(() => ({ account: null as null | { owner: string; executable: boolean }, down: false }));
vi.mock("@/lib/server/session", () => ({ requireActiveUser: vi.fn(async () => ({ user: { id: "u" } })) }));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
vi.mock("@/lib/server/errors", () => ({ recordError: vi.fn(async () => {}) }));
vi.mock("@/lib/server/db", () => ({ db: { wallet: { findFirst: vi.fn(async () => ({ id: "w", address: member })) } } }));
vi.mock("@/lib/server/rpc", () => ({ rpc: vi.fn(async () => { if (chain.down) throw new Error("rpc down"); return { value: chain.account }; }) }));
vi.mock("@/lib/server/vaults", () => ({ readMultisig: vi.fn(async () => ({ threshold: 1, transactionIndex: 0n, members: [{ key: member, mask: 7 }] })), readProgramConfig: vi.fn(), unsignedTx: vi.fn(async () => ({ transaction: "unsigned" })) }));

const propose = async (recipient = key()) => {
  const { POST } = await import("@/app/api/vaults/build/route");
  const r = await POST(new NextRequest("http://localhost/api/vaults/build", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify({ action: "propose", network: "devnet", multisig, member, recipient, amount: "1000" }) }), {} as never);
  return { status: r.status, body: await r.json() };
};
beforeEach(() => { chain.account = null; chain.down = false; });

describe("recipient of a vault transfer", () => {
  it("accepts a wallet, a new address and another vault, and refuses what cannot send the funds on", () => {
    expect(badRecipient(null)).toBe(false);
    expect(badRecipient({ owner: SYSTEM, executable: false })).toBe(false);
    for (const owner of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, SQUADS_PROGRAM_ID.toBase58()]) expect(badRecipient({ owner: String(owner), executable: false }), String(owner)).toBe(true);
    expect(badRecipient({ owner: "NativeLoader1111111111111111111111111111111", executable: true })).toBe(true);
  });

  it("the server builds no transaction for a wrong recipient", async () => {
    expect(await propose()).toMatchObject({ status: 200, body: { data: { transaction: "unsigned" } } });
    chain.account = { owner: String(TOKEN_2022_PROGRAM_ID), executable: false };
    expect(await propose()).toMatchObject({ status: 400, body: { error: { code: "BAD_REQUEST", details: { reason: "recipient" } } } });
  });

  it("the server builds none either when the recipient could not be looked up", async () => {
    chain.down = true;
    expect((await propose()).status).toBeGreaterThanOrEqual(500);
  });
});
