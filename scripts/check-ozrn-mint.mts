/**
 * Reads a freshly made $OZRN token from Mainnet and compares it with the plan in src/lib/ozrn.ts. Read-only: it has no key
 * and sends nothing. Run it before the metadata is made immutable, and again after.
 *
 *   npx tsx scripts/check-ozrn-mint.mts <mint address>
 */
import { fileURLToPath } from "node:url";
import { Connection, PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { decodeMetadata, metadataPda } from "../src/lib/solana/metaplex";
import { OZRN_SYMBOL, TOKENOMICS } from "../src/lib/ozrn";

export type MintSeen = {
  program: string; decimals: number; supply: string; mintAuthority: string | null; freezeAuthority: string | null;
  metadata: { name: string; symbol: string; uri: string; isMutable: boolean } | null;
  file: { name?: string; symbol?: string; image?: string } | null; pictureOk: boolean;
};
/** `later`: not a fault yet, but still to be done before the announcement. */
export type Finding = { what: string; ok: boolean; later?: boolean; seen: string };

export function compareWithPlan(m: MintSeen): Finding[] {
  const planned = (BigInt(TOKENOMICS.supply) * 10n ** BigInt(m.decimals)).toString();
  const md = m.metadata;
  return [
    { what: "Token program is SPL Token", ok: m.program === TOKEN_PROGRAM_ID.toBase58(), seen: m.program },
    { what: "Decimals are 6 or 9", ok: m.decimals === 6 || m.decimals === 9, seen: String(m.decimals) },
    { what: `Supply is exactly ${TOKENOMICS.supply}`, ok: m.supply === planned, seen: `${m.supply} base units` },
    { what: "Nobody can create more", ok: m.mintAuthority === null, seen: m.mintAuthority ?? "none" },
    { what: "Nobody can freeze", ok: m.freezeAuthority === null, seen: m.freezeAuthority ?? "none" },
    { what: "Name is OZRAN", ok: md?.name === "OZRAN", seen: md?.name ?? "no metadata" },
    { what: `Symbol is ${OZRN_SYMBOL}`, ok: md?.symbol === OZRN_SYMBOL, seen: md?.symbol ?? "no metadata" },
    { what: "File is at ozran.ir", ok: !!md?.uri.startsWith("https://ozran.ir/"), seen: md?.uri ?? "no metadata" },
    { what: "File says the same name and symbol", ok: !!md && m.file?.name === md.name && m.file?.symbol === md.symbol, seen: m.file ? `${m.file.name} / ${m.file.symbol}` : "not readable" },
    { what: "Picture opens", ok: m.pictureOk, seen: m.file?.image ?? "none" },
    { what: "Name and picture can no longer be changed", ok: md?.isMutable === false, later: true, seen: md ? (md.isMutable ? "still changeable" : "fixed") : "no metadata" },
  ];
}

async function read(c: Connection, mint: PublicKey): Promise<MintSeen> {
  const acc = (await c.getParsedAccountInfo(mint, "finalized")).value;
  const parsed = acc && "parsed" in acc.data ? acc.data.parsed : null;
  if (parsed?.type !== "mint") throw new Error("No token at this address on Mainnet (yet). Wait a minute after the mint.");
  const md = await c.getAccountInfo(metadataPda(mint), "finalized");
  const d = md && decodeMetadata(md.data);
  const get = (u: string) => fetch(u, { headers: { "User-Agent": "ozran-qa-tool" }, signal: AbortSignal.timeout(15_000) });
  const file = d ? await get(d.uri).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
  const pictureOk = file?.image ? await get(file.image).then((r) => r.ok && /^image\//.test(r.headers.get("content-type") ?? "")).catch(() => false) : false;
  const { decimals, supply, mintAuthority, freezeAuthority } = parsed.info;
  return { program: acc!.owner.toBase58(), decimals, supply, mintAuthority, freezeAuthority, metadata: d && { name: d.name, symbol: d.symbol, uri: d.uri, isMutable: d.isMutable }, file, pictureOk };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const mint = new PublicKey(process.argv[2] ?? "");
    const c = new Connection("https://api.mainnet-beta.solana.com", "finalized");
    const all = compareWithPlan(await read(c, mint));
    for (const f of all) console.log(`${f.ok ? "OK   " : f.later ? "LATER" : "WRONG"} ${f.what}: ${f.seen}`);
    const top = await c.getTokenLargestAccounts(mint, "finalized").then((r) => r.value).catch(() => null);
    if (top) for (const h of top.slice(0, 10)) console.log(`      ${h.uiAmountString} in ${h.address.toBase58()}`);
    else console.log("      The largest accounts could not be read now.");
    process.exitCode = all.some((f) => !f.ok && !f.later) ? 1 : 0;
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
