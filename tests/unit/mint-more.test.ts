import { describe, expect, it } from "vitest";
import { checkMintMore, type ParsedIx } from "@/lib/solana/mint-more";

const mint = "Mint111111111111111111111111111111111111111";
const me = "Me11111111111111111111111111111111111111111";
const ix = (o: Partial<{ program: string; type: string; mint: string; amount: string; auth: string; checked: boolean }> = {}): ParsedIx => ({
  program: o.program ?? "spl-token", programId: "x",
  parsed: { type: o.type ?? (o.checked === false ? "mintTo" : "mintToChecked"), info: { mint: o.mint ?? mint, mintAuthority: o.auth ?? me, ...(o.checked === false ? { amount: o.amount ?? "500" } : { tokenAmount: { amount: o.amount ?? "500" } }) } },
});
const ata: ParsedIx = { program: "spl-associated-token-account", programId: "y", parsed: { type: "createIdempotent", info: {} } };
const a = { mint, amount: "500", wallets: [me] };

describe("checkMintMore", () => {
  it("accepts one mint of the recorded amount by the user's authority (checked or plain, either token program)", () => {
    expect(checkMintMore([ata, ix()], a)).toBeNull();
    expect(checkMintMore([ix({ checked: false })], a)).toBeNull();
    expect(checkMintMore([ix({ program: "spl-token-2022" })], a)).toBeNull();
  });
  it.each([
    ["no mint", [ata], /exactly one/],
    ["two mints (one hidden extra)", [ix(), ix()], /exactly one/],
    ["a mint of another token alongside", [ix(), ix({ mint: "Other1111111111111111111111111111111111111" })], /exactly one/],
    ["only another token", [ix({ mint: "Other1111111111111111111111111111111111111" })], /exactly one/],
    ["a different amount", [ix({ amount: "5000" })], /amount/],
    ["someone else's authority", [ix({ auth: "Else1111111111111111111111111111111111111" })], /authority/],
    ["a non-token program faking the shape", [ix({ program: "evil" })], /exactly one/],
  ])("rejects %s", (_l, ixs, re) => {
    expect(checkMintMore(ixs as ParsedIx[], a)).toMatch(re as RegExp);
  });
});
