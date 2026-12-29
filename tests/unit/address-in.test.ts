import { describe, expect, it } from "vitest";
import { addressIn } from "@/lib/address-in";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

describe("addressIn", () => {
  it.each([MINT, `  ${MINT}\n`, `https://solscan.io/token/${MINT}`, `https://pump.fun/coin/${MINT}?x=1`, `https://ozran.ir/fa/app/scanner/token?address=${MINT}&network=mainnet`])("finds it in %s", (s) => {
    expect(addressIn(s)).toBe(MINT);
  });
  it.each(["", "bonk", "0x6982508145454Ce325dDbE47a25d4ec3d2311933", `${MINT}${MINT}`, MINT.replace("D", "0")])("finds none in %s", (s) => {
    expect(addressIn(s)).toBeNull();
  });
});
