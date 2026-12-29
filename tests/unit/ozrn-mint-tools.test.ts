/** The two tools for the day $OZRN is minted: the comparison with the plan, and the files that become part of the release. */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compareWithPlan, type MintSeen } from "../../scripts/check-ozrn-mint.mts";
import { pumpShown } from "@/lib/ozrn";
// @ts-expect-error -- plain JavaScript, no types
import { filesToPin } from "../../scripts/pin-token-metadata.mjs";

const uri = `https://ozran.ir/api/tokens/metadata/${"c".repeat(25)}`;
const right: MintSeen = {
  program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", decimals: 6, supply: "1000000000000000", mintAuthority: null, freezeAuthority: null,
  metadata: { name: "OZRAN", symbol: "OZRN", uri, isMutable: false }, file: { name: "OZRAN", symbol: "OZRN", image: "https://ozran.ir/token/ozrn.png" }, pictureOk: true,
};
const wrong = (m: Partial<MintSeen>) => compareWithPlan({ ...right, ...m }).filter((f) => !f.ok);

describe("compareWithPlan", () => {
  it("accepts the token of the plan, with 6 or 9 decimals", () => {
    expect(wrong({})).toEqual([]);
    expect(wrong({ decimals: 9, supply: "1000000000000000000" })).toEqual([]);
  });

  it.each<[string, Partial<MintSeen>, RegExp]>([
    ["a missing zero in the supply", { supply: "100000000000000" }, /^Supply/],
    ["someone who can create more", { mintAuthority: "x" }, /create more/],
    ["someone who can freeze", { freezeAuthority: "x" }, /freeze/],
    ["Token-2022", { program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" }, /program/],
    ["a letter wrong in the symbol", { metadata: { ...right.metadata!, symbol: "0ZRN" }, file: { ...right.file!, symbol: "0ZRN" } }, /^Symbol/],
    ["a file somewhere else", { metadata: { ...right.metadata!, uri: "https://ozran.ir.example/x" } }, /ozran\.ir/],
    ["a file that cannot be read", { file: null }, /same name/],
    ["a picture that does not open", { pictureOk: false }, /Picture/],
  ])("names %s, and only that", (_, m, what) => {
    const f = wrong(m);
    expect(f).toHaveLength(1);
    expect(f[0].what).toMatch(what);
    expect(f[0].later).toBeUndefined();
  });

  it("metadata that can still change is a step to do, not a fault", () => {
    expect(wrong({ metadata: { ...right.metadata!, isMutable: true } })).toMatchObject([{ later: true }]);
  });

  it("a token without metadata is not accepted", () => {
    expect(wrong({ metadata: null, file: null, pictureOk: false }).filter((f) => !f.later).length).toBeGreaterThan(3);
  });
});

describe("filesToPin", () => {
  const upload = `/api/uploads/${"a".repeat(32)}.png`;
  const site = (image: string, type = "image/png") => async (u: string) => u === uri ? Response.json({ name: "OZRAN", symbol: "OZRN", image }) : new Response("png", { headers: { "content-type": type } });

  it("takes the file, and the picture when OZRAN hosts it in the database", async () => {
    const paths = async (image: string) => (await filesToPin(uri, site(image))).map((f: [string, Buffer]) => f[0]);
    expect(await paths(`https://ozran.ir${upload}`)).toEqual([uri.slice("https://ozran.ir/".length), upload.slice(1)]);
    expect(await paths("https://ozran.ir/token/ozrn.png")).toHaveLength(1);
  });

  it("refuses other addresses and incomplete tokens", async () => {
    for (const bad of ["", "https://example.com/api/tokens/metadata/" + "c".repeat(25), "https://ozran.ir/api/tokens/metadata/../../../x", uri + "?a=1", uri.replace("https", "http")]) await expect(filesToPin(bad, site("https://ozran.ir/token/ozrn.png"))).rejects.toThrow();
    await expect(filesToPin(uri, site("https://ozran.ir/token/ozrn.png", "text/html"))).rejects.toThrow(/answered/);
    await expect(filesToPin(uri, async () => Response.json({ name: "OZRAN", symbol: "OZRN" }))).rejects.toThrow(/picture/);
  });
});

it("the picture of $OZRN is a square PNG that is part of the release", () => {
  expect(existsSync("public/token/ozrn.png")).toBe(true);
  const b = readFileSync("public/token/ozrn.png");
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([512, 512]);
  expect(b.length).toBeLessThan(200_000);
});

it("pump.fun is named only for a token made there (BUG-132)", () => {
  const own = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", there = "BEh6G3HUtWnidvA6UiFiwPi1tF3WofPzpc7Zj4RWpump";
  expect(pumpShown(own, undefined)).toBeNull();
  expect(pumpShown(own, null)).toBeNull();
  expect(pumpShown(there, undefined)).toBeUndefined();
  expect(pumpShown(there, null)).toBeNull();
  expect(pumpShown(own, { complete: true, soldPct: null })).toEqual({ complete: true, soldPct: null });
});
