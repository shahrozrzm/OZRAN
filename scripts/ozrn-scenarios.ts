/**
 * $OZRN tokenomics *scenarios* (not decisions). Runs the Launch Simulator engine (src/lib/sim/launch.ts) on a few
 * candidate allocations for a 1,000,000,000 supply and writes the tables into docs/OZRN_TOKENOMICS_SCENARIOS.md
 * between the GENERATED markers. Every number is a deterministic model output under the stated assumptions.
 * Run: npx tsx scripts/ozrn-scenarios.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { simulate, validate, type SimInput } from "../src/lib/sim/launch";

const SUPPLY = 1_000_000_000;
const SOL_USD = 150; // assumption for USD columns only; not a price quote
const base = { totalSupply: SUPPLY, buyVolumeSol: 100, sellVolumeSol: 60, buyers: 200, feeBps: 25, solUsd: SOL_USD };

type Cand = { id: string; title: string; creator: number; team: number; marketing: number; community: number; vesting: number };
export const CANDIDATES: Cand[] = [
  { id: "S1", title: "Community-heavy, long vesting", creator: 10, team: 10, marketing: 10, community: 70, vesting: 24 },
  { id: "S2", title: "Balanced treasury, 36-month vesting", creator: 15, team: 15, marketing: 15, community: 55, vesting: 36 },
  { id: "S3", title: "Counter-example: insider-heavy, short vesting", creator: 15, team: 25, marketing: 10, community: 50, vesting: 6 },
];
export const LIQUIDITY = [
  { sol: 50, tokens: 200_000_000 },
  { sol: 200, tokens: 200_000_000 },
];

const f = (n: number, d = 2) => n.toLocaleString("en-US", { maximumFractionDigits: d });
const fe = (n: number) => n.toExponential(3);

function inputFor(c: Cand, l: { sol: number; tokens: number }): SimInput {
  const raw = {
    ...base, name: "OZRAN", symbol: "OZRN", initialPriceSol: l.sol / l.tokens, liquiditySol: l.sol, liquidityTokens: l.tokens,
    creatorPct: c.creator, teamPct: c.team, marketingPct: c.marketing, communityPct: c.community, vestingMonths: c.vesting,
  };
  const v = validate(raw);
  if (!v.ok) throw new Error(`${c.id}: ${JSON.stringify(v.errors)}`);
  return v.input;
}

export function run(): string {
  const out: string[] = [];
  out.push(`Assumptions: supply ${f(SUPPLY)}; pool fee ${base.feeBps / 100}%; SOL = $${SOL_USD} (illustrative only); hypothetical flow of ${base.buyVolumeSol} SOL bought and ${base.sellVolumeSol} SOL sold across ${base.buyers} trades, scaled ×0.5/×1.5, ×1/×1 and ×2/×0.5 by the conservative, balanced and aggressive scenarios. Creator and team vest linearly; marketing and community count as unlocked at launch. That is the simulator's model and the *worst case* for sell pressure if those buckets are in fact locked.`);
  out.push("");
  for (const c of CANDIDATES) {
    out.push(`### ${c.id}. ${c.title}`);
    out.push("");
    out.push(`Allocation: creator/treasury ${c.creator}% · team ${c.team}% · marketing ${c.marketing}% · community (incl. liquidity) ${c.community}% · vesting ${c.vesting} months.`);
    out.push("");
    out.push("| Pool at launch | Price (SOL) | Circulating at launch | Market cap | FDV | Pool / MC | 1 SOL buy impact | 10 SOL buy impact | Supply needed to drain 50% of pool | Insiders could drain 50%? | Conservative / balanced / aggressive | Warnings |");
    out.push("|---|---|---|---|---|---|---|---|---|---|---|---|");
    for (const l of LIQUIDITY) {
      const r = simulate(inputFor(c, l));
      const i1 = r.impact.find((x) => x.side === "buy" && x.amount === 1)!;
      const i10 = r.impact.find((x) => x.side === "buy" && x.amount === 10)!;
      const d50 = r.depletion.find((d) => d.drainPct === 50)!;
      const sc = r.scenarios.map((s) => `${s.changePct >= 0 ? "+" : ""}${f(s.changePct, 1)}%`).join(" / ");
      out.push(`| ${l.sol} SOL + ${f(l.tokens / 1e6)}M OZRN | ${fe(r.priceSol)} | ${f(r.circulatingAtLaunch / 1e6)}M (${f((r.circulatingAtLaunch / SUPPLY) * 100, 1)}%) | ${f(r.marketCapSol, 0)} SOL ($${f(r.marketCapUsd, 0)}) | ${f(r.fdvSol, 0)} SOL ($${f(r.fdvUsd, 0)}) | ${f(r.liquidityRatioPct, 1)}% | ${f(i1.priceImpactPct)}% | ${f(i10.priceImpactPct)}% | ${f(d50.supplyPct, 1)}% | ${d50.insidersCan ? "yes" : "no"} | ${sc} | ${r.warnings.map((w) => w.code).join(", ") || "none"} |`);
    }
    out.push("");
    const v = simulate(inputFor(c, LIQUIDITY[0])).vesting;
    const at = (m: number) => v.reduce((best, row) => (row.month <= m ? row : best), v[0]);
    const months = [0, 6, 12, 24, 36].filter((m) => m <= Math.max(c.vesting, 12));
    out.push(`Circulating supply over time: ${months.map((m) => `month ${m}: ${f(at(m).circulatingPct, 1)}%`).join(" · ")}.`);
    out.push("");
  }
  return out.join("\n");
}

if (process.argv[1]?.endsWith("ozrn-scenarios.ts")) {
  const p = "docs/OZRN_TOKENOMICS_SCENARIOS.md";
  const doc = readFileSync(p, "utf8");
  const a = "<!-- GENERATED:START -->";
  const b = "<!-- GENERATED:END -->";
  writeFileSync(p, doc.slice(0, doc.indexOf(a) + a.length) + "\n" + run() + "\n" + doc.slice(doc.indexOf(b)));
  console.log("wrote", p);
}
