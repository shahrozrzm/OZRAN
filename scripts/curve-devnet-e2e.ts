/**
 * Live DEVNET end-to-end run of the bonding curve, the Raydium CPMM migration and the token locker, using the app's own
 * client (src/lib/launchpad/curve.ts). Devnet SOL only: refuses any other cluster. Run by the "Devnet evidence"
 * workflow (mode=curve); every transaction is printed with an explorer link for docs/TEST_EVIDENCE.md.
 *
 * Curve A (LP burned): new token with no mint or freeze authority → create curve with launch protection → buy inside
 *   the protection window → over-cap buy and sell refused by the program → after the window: sell → migrate refused
 *   before graduation → buy to the threshold (cut exactly at it) → buy refused after graduation → migrate by a third
 *   wallet (permissionless) → pool reserves, opening price, burned tokens and LP burn checked on chain → a real swap
 *   in the new pool.
 * Curve B (LP locked 1 day): graduate → migrate → LP held by the program → withdrawal refused (still locked; and from
 *   a wallet that is not the creator).
 * Lock: tranche vesting to a beneficiary → claim by someone else refused → first tranche claimed → second refused.
 * Squat (part "squat", not run by default): a holder opens the curve's canonical Raydium pool first and sends a few tokens
 *   to the migration helper account → graduate → migration at the canonical address fails → migration into a fresh,
 *   signing pool address succeeds, the extra tokens are burned, and the new pool trades.
 *
 * The deployer is the creator. A throwaway BUYER, MIGRATOR and TREASURY are made here and never stored; leftover SOL
 * goes back to the deployer at the end. Costs about 0.7 Devnet SOL (pool fees, the SOL that goes into the two pools,
 * account rent).
 * Usage: npx tsx scripts/curve-devnet-e2e.ts <devnetRpcUrl> <deployerKeypairFile> [parts: A,B,lock,squat,wizard,swap=<pool>]
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  AuthorityType, MINT_SIZE, NATIVE_MINT, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createInitializeMint2Instruction, createMintToInstruction,
  createSetAuthorityInstruction, createTransferInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  buildBuy, buildClaimLock, buildCreateCurve, buildCreateLock, buildMigrate, buildSell, buildWithdrawLp, canonicalPool, curveReserves, curveSolVaultPda, curveTokenVaultPda, decodeCurve,
  decodeTokenLock, deriveCurve, migrationAccounts, migrationPoolSigner, poolTokens, quoteBuy, quoteSell, validateCurveArgs, withSlippage, type CreateCurveArgs, type CurveState,
} from "../src/lib/launchpad/curve";
import { LAUNCHPAD_PROGRAM_ID } from "../src/lib/launchpad/program";
import { TEMPLATES, planLaunch } from "../src/lib/launchpad/launch-plan";
import { analyzeLaunch } from "../src/lib/launchpad/launch-intel";
import { estimateCost } from "../src/lib/launchpad/launch-cost";
import { buildCreatePoolIxs, buildSwapIxs, cpmmConfigAddress, decodePool, loadConfig, loadPoolState, quoteExactIn } from "../src/lib/solana/cpmm";

const [rpc, keyFile, partsArg] = process.argv.slice(2);
// Which parts to run (default: all). "swap=<pool>" only swaps in an existing pool (e.g. one made by an earlier run).
const parts = (partsArg || "A,B,lock").split(",").map((x) => x.trim()).filter(Boolean);
const want = (p: string) => parts.includes(p);
const swapPool = parts.find((p) => p.startsWith("swap="))?.slice(5);
if (!rpc || !keyFile || !/devnet/.test(rpc)) throw new Error("usage: curve-devnet-e2e.ts <devnetRpcUrl> <deployerKeypairFile> (devnet only)");
const SOL = 1_000_000_000n;
const TOK = 1_000_000n;
const link = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const addr = (a: PublicKey | string) => `https://explorer.solana.com/address/${a.toString()}?cluster=devnet`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label: string, ok: boolean) => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); if (!ok) failed = true; };

async function main() {
  const c = new Connection(rpc, "confirmed");
  if ((await c.getGenesisHash()) !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("Not devnet: refusing to run");
  const creator = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyFile, "utf8")) as number[]));
  const buyer = Keypair.generate();
  const migrator = Keypair.generate();
  const treasury = Keypair.generate();
  const ammConfig = cpmmConfigAddress(0, "devnet");
  console.log(`program ${addr(LAUNCHPAD_PROGRAM_ID)}\ncreator ${creator.publicKey.toBase58()} (balance ${(await c.getBalance(creator.publicKey)) / 1e9} SOL)\n`);

  const step = async (name: string, ixs: TransactionInstruction[], signers: Keypair[]) => {
    const sig = await sendAndConfirmTransaction(c, new Transaction().add(...ixs), signers, { commitment: "confirmed" });
    console.log(`tx    ${name}: ${link(sig)}`);
    return sig;
  };
  /** The launchpad program itself must reject it with `code` (simulation by the RPC node; nothing is sent). */
  const refused = async (name: string, ixs: TransactionInstruction[], signers: Keypair[], code: string) => {
    try { await sendAndConfirmTransaction(c, new Transaction().add(...ixs), signers, { commitment: "confirmed" }); console.log(`      ${name}: ACCEPTED`); return false; }
    catch (e) {
      const logs = ((e as { logs?: string[] }).logs ?? []).join("\n");
      const got = /Error Code: (\w+)/.exec(logs)?.[1] ?? String(e).slice(0, 120);
      const byProgram = logs.includes(`Program ${LAUNCHPAD_PROGRAM_ID} failed`);
      console.log(`      ${name}: refused by ${byProgram ? "the program" : "something else"} (${got})`);
      return byProgram && got === code;
    }
  };
  const readCurve = async (a: PublicKey) => decodeCurve(a, (await c.getAccountInfo(a, "confirmed"))!.data)!;
  const balance = async (owner: PublicKey, mint: PublicKey) => BigInt((await c.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, owner, true)).catch(() => ({ value: { amount: "0" } }))).value.amount);

  await step("fund throwaway buyer, migrator and treasury", [
    // The squat part also pays Raydium's pool-creation fee for the squatter's pool.
    SystemProgram.transfer({ fromPubkey: creator.publicKey, toPubkey: buyer.publicKey, lamports: 150_000_000 + (want("squat") ? 350_000_000 : 0) }),
    SystemProgram.transfer({ fromPubkey: creator.publicKey, toPubkey: migrator.publicKey, lamports: 20_000_000 }),
    // A fee recipient must already hold its rent-exempt minimum: a fee smaller than that cannot open a new account.
    SystemProgram.transfer({ fromPubkey: creator.publicKey, toPubkey: treasury.publicKey, lamports: 1_000_000 }),
  ], [creator]);

  /** A fresh 6-decimal SPL mint: 1B tokens to the creator, then the mint authority is revoked (no freeze authority). */
  async function newToken(label: string) {
    const mint = Keypair.generate();
    const ata = getAssociatedTokenAddressSync(mint.publicKey, creator.publicKey);
    await step(`${label}: create token, mint 1B, revoke mint authority`, [
      SystemProgram.createAccount({ fromPubkey: creator.publicKey, newAccountPubkey: mint.publicKey, lamports: await c.getMinimumBalanceForRentExemption(MINT_SIZE), space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
      createInitializeMint2Instruction(mint.publicKey, 6, creator.publicKey, null),
      createAssociatedTokenAccountIdempotentInstruction(creator.publicKey, ata, creator.publicKey, mint.publicKey),
      createMintToInstruction(mint.publicKey, ata, creator.publicKey, 1_000_000_000n * TOK),
      createSetAuthorityInstruction(mint.publicKey, creator.publicKey, AuthorityType.MintTokens, null),
    ], [creator, mint]);
    return mint.publicKey;
  }

  const G = 360_000_000n, RES = 200_000_000n, VS = SOL, SUPPLY = 700_000_000n * TOK;
  // Curve supply + migration tokens must fit in the 1B minted (about 885M here); the rest funds the lock test.
  const d = deriveCurve({ curveSupply: SUPPLY, virtualSol: VS, graduationSol: G, migrationReserve: RES, sellThroughBps: 8_000 });
  if (SUPPLY + d.migrationTokens > 1_000_000_000n * TOK) throw new Error("curve deposit exceeds the minted supply");
  const argsFor = (now: number, over: Partial<CreateCurveArgs>): CreateCurveArgs => ({
    virtualSol: VS, virtualToken: d.virtualToken, curveSupply: SUPPLY, migrationTokens: d.migrationTokens, graduationSol: G, migrationReserve: RES,
    platformFeeBps: 100, creatorFeeBps: 50, maxBuySol: 0n, maxSellTokens: 0n, maxWalletTokens: 0n, startTs: now, protectionSeconds: 0,
    protectionMaxBuySol: 0n, protectionNoSell: false, protectionOneBuyPerSlot: false, lpMode: "burn", lpLockSeconds: 0, ...over,
  });
  const slot = async () => (await c.getBlockTime(await c.getSlot("confirmed"))) ?? Math.floor(Date.now() / 1000);

  /** Raydium refuses swaps until the pool's open time (creation + 1 s), so wait a moment first. */
  async function swapIn(poolAddr: PublicKey, label: string) {
    await sleep(4000);
    const pool = decodePool(poolAddr, (await c.getAccountInfo(poolAddr))!.data, "devnet");
    const st = await loadPoolState(c, pool);
    const q = st ? quoteExactIn(st, "buy", 5_000_000n, 100) : null;
    if (!st || !q) { check(`${label}: pool state readable and quotable`, false); return; }
    const tokenMint = st.solIs0 ? pool.mint1 : pool.mint0;
    const before = await balance(buyer.publicKey, tokenMint);
    await step(`${label}: buyer swaps 0.005 SOL in the Raydium pool`, buildSwapIxs({ owner: buyer.publicKey, state: st, side: "buy", amountIn: 5_000_000n, minOut: q.minOut }), [buyer]);
    check(`${label}: the pool trades (received at least the minimum out)`, (await balance(buyer.publicKey, tokenMint)) - before >= q.minOut);
  }

  try {
  if (swapPool) await swapIn(new PublicKey(swapPool), "existing pool");

  if (want("A")) {
  // ------------------------------------------------------------------ Curve A
  console.log("\n## Curve A — launch protection, trading, graduation, migration with LP burned\n");
  const mintA = await newToken("A");
  const nowA = await slot();
  const argsA = argsFor(nowA, { protectionSeconds: 45, protectionMaxBuySol: 50_000_000n, protectionNoSell: true, protectionOneBuyPerSlot: true });
  check("client validation accepts curve A", validateCurveArgs(argsA, nowA) === null);
  const a = buildCreateCurve({ creator: creator.publicKey, mint: mintA, platformTreasury: treasury.publicKey, network: "devnet", ammConfig, args: argsA });
  await step("A: create curve (deposit curve supply + migration tokens)", a.ixs, [creator]);
  let A = await readCurve(a.curve);
  console.log(`      curve ${addr(a.curve)}`);
  check("A: status trading, reserves as created", A.status === "trading" && A.vs === VS && A.realToken === SUPPLY && A.protectionNoSell);

  const q1 = quoteBuy(curveReserves(A), 30_000_000n, A.platformFeeBps, A.creatorFeeBps, A.graduationSol - A.realSol);
  const t0 = await c.getBalance(treasury.publicKey).catch(() => 0);
  await step("A: buyer buys 0.03 SOL inside the protection window", buildBuy({ trader: buyer.publicKey, curve: A, maxSol: 30_000_000n, minTokensOut: withSlippage(q1.tokensOut, 50) }), [buyer]);
  check("A: buyer received exactly the quoted tokens", (await balance(buyer.publicKey, mintA)) === q1.tokensOut);
  check("A: platform fee reached the treasury", BigInt((await c.getBalance(treasury.publicKey)) - t0) === q1.platformFee);
  A = await readCurve(a.curve);
  check("A: curve reserves equal the client's quote", A.vs === q1.after.vs && A.vt === q1.after.vt && A.realSol === q1.after.realSol);
  check("A: second 0.03 SOL buy refused (0.06 > 0.05 SOL protection cap)", await refused("over-cap buy", buildBuy({ trader: buyer.publicKey, curve: A, maxSol: 30_000_000n, minTokensOut: 0n }), [buyer], "ProtectionWalletLimit"));
  check("A: sell refused during the no-sell window", await refused("sell in window", buildSell({ trader: buyer.publicKey, curve: A, tokensIn: TOK, minSolOut: 0n }), [buyer], "SellLocked"));
  check("A: migrate refused before graduation", await refused("early migrate", buildMigrate({ payer: migrator.publicKey, curve: A }), [migrator], "NotGraduated"));

  const wait = A.protectionEndTs - (await slot()) + 3;
  if (wait > 0) { console.log(`      waiting ${wait}s for the protection window to end`); await sleep(wait * 1000); }
  A = await readCurve(a.curve);
  const half = q1.tokensOut / 2n;
  const s1 = quoteSell(curveReserves(A), half, A.platformFeeBps, A.creatorFeeBps);
  const b0 = await c.getBalance(buyer.publicKey);
  await step("A: buyer sells half after the window", buildSell({ trader: buyer.publicKey, curve: A, tokensIn: half, minSolOut: withSlippage(s1.solOutNet, 50) }), [buyer]);
  const b1 = await c.getBalance(buyer.publicKey);
  check("A: seller got the quoted SOL (less the 5000-lamport fee)", BigInt(b1 - b0) === s1.solOutNet - 5000n);
  const vault = await c.getBalance(curveSolVaultPda(a.curve));
  A = await readCurve(a.curve);
  check("A: SOL vault holds rent + real SOL exactly", BigInt(vault) === BigInt(await c.getMinimumBalanceForRentExemption(0)) + A.realSol);

  const room = A.graduationSol - A.realSol;
  const qg = quoteBuy(curveReserves(A), 500_000_000n, A.platformFeeBps, A.creatorFeeBps, room);
  check("A: the client cuts the big buy at the threshold", qg.capped && qg.solIn === room);
  await step("A: creator buys to the threshold (0.5 SOL budget, cut at 0.36)", buildBuy({ trader: creator.publicKey, curve: A, maxSol: 500_000_000n, minTokensOut: withSlippage(qg.tokensOut, 50) }), [creator]);
  A = await readCurve(a.curve);
  check("A: graduated at exactly the threshold", A.status === "graduated" && A.realSol === G);
  check("A: buy refused after graduation", await refused("late buy", buildBuy({ trader: buyer.publicKey, curve: A, maxSol: 10_000_000n, minTokensOut: 0n }), [buyer], "NotTrading"));

  const expectPool = poolTokens(A.vs, A.vt, A.realSol, A.migrationReserve);
  const x = migrationAccounts(A);
  const supply0 = BigInt((await c.getTokenSupply(mintA)).value.amount);
  const cr0 = await c.getBalance(creator.publicKey);
  await step("A: a third wallet migrates into Raydium CPMM (permissionless)", buildMigrate({ payer: migrator.publicKey, curve: A }), [migrator]);
  const Am = await readCurve(a.curve);
  console.log(`      pool ${addr(Am.pool)}`);
  check("A: status migrated, pool and LP mint are the CPMM PDAs", Am.status === "migrated" && Am.pool.equals(x.pool) && Am.lpMint.equals(x.lpMint));
  const solIs0 = x.m0.equals(NATIVE_MINT);
  const poolSolBal = BigInt((await c.getTokenAccountBalance(solIs0 ? x.vault0 : x.vault1)).value.amount);
  const poolTokBal = BigInt((await c.getTokenAccountBalance(solIs0 ? x.vault1 : x.vault0)).value.amount);
  check(`A: pool holds ${Number(G - RES) / 1e9} SOL and the expected tokens`, poolSolBal === G - RES && poolTokBal === expectPool && Am.poolTokens === expectPool);
  const curvePrice = Number(A.vs) / Number(A.vt), poolPrice = Number(poolSolBal) / Number(poolTokBal);
  check(`A: pool opens at the curve's final price (curve ${curvePrice.toExponential(6)}, pool ${poolPrice.toExponential(6)})`, Math.abs(poolPrice / curvePrice - 1) < 1e-6);
  check("A: unsold and unneeded tokens burned", BigInt((await c.getTokenSupply(mintA)).value.amount) === supply0 - Am.burnedTokens);
  const lpSupply = BigInt((await c.getTokenSupply(Am.lpMint)).value.amount);
  check(`A: LP tokens burned (LP supply in circulation: ${lpSupply})`, (await balance(curveSolVaultPda(a.curve), Am.lpMint)) === 0n && Am.lpAmount > 0n && lpSupply === 0n);
  check("A: leftover migration reserve returned to the creator", (await c.getBalance(creator.publicKey)) > cr0);

  await swapIn(Am.pool, "A");
  }

  if (want("B")) {
  // ------------------------------------------------------------------ Curve B
  console.log("\n## Curve B — LP locked for one day\n");
  const mintB = await newToken("B");
  const nowB = await slot();
  const bc = buildCreateCurve({ creator: creator.publicKey, mint: mintB, platformTreasury: treasury.publicKey, network: "devnet", ammConfig, args: argsFor(nowB, { lpMode: "lock", lpLockSeconds: 86_400 }) });
  await step("B: create curve (LP lock 1 day)", bc.ixs, [creator]);
  let B = await readCurve(bc.curve);
  console.log(`      curve ${addr(bc.curve)}`);
  await step("B: creator buys to the threshold", buildBuy({ trader: creator.publicKey, curve: B, maxSol: 500_000_000n, minTokensOut: 0n }), [creator]);
  B = await readCurve(bc.curve);
  check("B: graduated", B.status === "graduated");
  await step("B: migrate (permissionless)", buildMigrate({ payer: migrator.publicKey, curve: B }), [migrator]);
  B = await readCurve(bc.curve);
  console.log(`      pool ${addr(B.pool)}`);
  check("B: LP held by the program until the unlock time", B.status === "migrated" && (await balance(curveSolVaultPda(bc.curve), B.lpMint)) === B.lpAmount && B.lpUnlockTs >= nowB + 86_400);
  check("B: creator's early withdrawal refused", await refused("early LP withdrawal", buildWithdrawLp({ creator: creator.publicKey, curve: B }), [creator], "StillLocked"));
  check("B: withdrawal by another wallet refused", await refused("LP withdrawal by a stranger", buildWithdrawLp({ creator: buyer.publicKey, curve: B }), [buyer], "Unauthorized"));
  await swapIn(B.pool, "B");
  }

  if (want("squat")) {
  // ------------------------------------------------------------------ Curve S
  console.log("\n## Curve S — someone opens the canonical pool first; migration still works at a fresh address\n");
  const mintS = await newToken("S");
  const sc = buildCreateCurve({ creator: creator.publicKey, mint: mintS, platformTreasury: treasury.publicKey, network: "devnet", ammConfig, args: argsFor(await slot(), {}) });
  await step("S: create curve", sc.ixs, [creator]);
  let S = await readCurve(sc.curve);
  console.log(`      curve ${addr(sc.curve)}`);
  await step("S: buyer buys 0.02 SOL", buildBuy({ trader: buyer.publicKey, curve: S, maxSol: 20_000_000n, minTokensOut: 0n }), [buyer]);
  const cfg = await loadConfig(c, 0, "devnet");
  if (!cfg) throw new Error("CPMM config 0 not readable");
  const squat = buildCreatePoolIxs({ owner: buyer.publicKey, config: cfg, tokenMint: mintS, tokenProgram: TOKEN_PROGRAM_ID, solAmount: 10_000_000n, tokenAmount: TOK });
  check("S: the squatter's pool is the curve's canonical pool address", squat.pool.equals(canonicalPool(S)));
  await step("S: buyer opens the canonical Raydium pool first (0.01 SOL + 1 token)", squat.ixs, [buyer]);
  const solVaultS = curveSolVaultPda(sc.curve);
  const helper = getAssociatedTokenAddressSync(mintS, solVaultS, true);
  await step("S: buyer sends 7 base units to the migration helper token account", [
    createAssociatedTokenAccountIdempotentInstruction(buyer.publicKey, helper, solVaultS, mintS),
    createTransferInstruction(getAssociatedTokenAddressSync(mintS, buyer.publicKey), helper, buyer.publicKey, 7n),
  ], [buyer]);
  await step("S: creator buys to the threshold", buildBuy({ trader: creator.publicKey, curve: S, maxSol: 500_000_000n, minTokensOut: 0n }), [creator]);
  S = await readCurve(sc.curve);
  check("S: graduated", S.status === "graduated");
  let canonicalFailed = false;
  try { await sendAndConfirmTransaction(c, new Transaction().add(...buildMigrate({ payer: migrator.publicKey, curve: S })), [migrator], { commitment: "confirmed" }); }
  catch { canonicalFailed = true; }
  check("S: migration into the taken canonical address fails (simulation; nothing sent)", canonicalFailed);
  const fresh = migrationPoolSigner(!!(await c.getAccountInfo(canonicalPool(S), "confirmed")));
  check("S: the client picks a fresh pool address", fresh != null);
  const supplyS = BigInt((await c.getTokenSupply(mintS)).value.amount);
  await step("S: a third wallet migrates into a fresh pool address (signed by its new keypair)", buildMigrate({ payer: migrator.publicKey, curve: S, pool: fresh!.publicKey }), [migrator, fresh!]);
  const Sm = await readCurve(sc.curve);
  console.log(`      pool ${addr(Sm.pool)}`);
  check("S: migrated into the fresh pool", Sm.status === "migrated" && Sm.pool.equals(fresh!.publicKey));
  check("S: the 7 extra tokens were burned with the rest", Sm.burnedTokens === S.realToken + (S.migrationTokens - Sm.poolTokens) + 7n
    && BigInt((await c.getTokenSupply(mintS)).value.amount) === supplyS - Sm.burnedTokens);
  check("S: the helper token account is closed", (await c.getAccountInfo(helper, "confirmed")) === null);
  await swapIn(Sm.pool, "S");
  }

  if (want("wizard")) {
  // ------------------------------------------------------------------ Launch wizard
  console.log("\n## Wizard — template plan, Launch Intelligence and the pre-signing cost estimate against a real create\n");
  const mintW = await newToken("W");
  const ataW = getAssociatedTokenAddressSync(mintW, creator.publicKey);
  const balW = BigInt((await c.getTokenAccountBalance(ataW, "confirmed")).value.amount);
  const nowW = await slot();
  const planW = planLaunch(TEMPLATES.beginner, { balance: balW, supply: 1_000_000_000n * TOK, decimals: 6, platformFeeBps: 100, now: nowW });
  if ("error" in planW) throw new Error(`wizard plan: ${planW.error}`);
  check("W: the beginner template plan passes the program's validation", planW.err === null && !planW.overBalance);
  // The public RPC rate-limits this call hard; like the wizard, a failed lookup is "not checked", never a pass.
  let largest: Awaited<ReturnType<typeof c.getTokenLargestAccounts>> | null = null;
  for (let i = 0; i < 4 && !largest; i++) {
    largest = await c.getTokenLargestAccounts(mintW, "confirmed").catch(() => null);
    if (!largest) await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
  }
  const intelW = analyzeLaunch({
    args: planW.args, now: nowW, supply: 1_000_000_000n * TOK, walletBalance: balW, deposit: planW.deposit, sold: planW.sold, poolSol: planW.poolSol,
    startPrice: planW.startPrice, gradPrice: planW.gradPrice, mintAuthority: null, freezeAuthority: null, classic: true,
    holders: largest ? largest.value.map((x) => ({ owner: x.address.equals(ataW) ? creator.publicKey.toBase58() : null, amount: BigInt(x.amount) })) : null, creator: creator.publicKey.toBase58(),
  });
  if (!largest) console.log("      largest holders: not checked (RPC rate limit)");
  console.log(`      findings: ${intelW.findings.map((x) => `${x.level}:${x.id}`).join(", ")}`);
  check("W: Launch Intelligence reports burned LP as good and no mint-authority risk", intelW.findings.some((x) => x.id === "lpBurned" && x.level === "good") && !intelW.findings.some((x) => x.id === "mintAuthority"));
  const w = buildCreateCurve({ creator: creator.publicKey, mint: mintW, platformTreasury: treasury.publicKey, network: "devnet", ammConfig, args: planW.args });
  const est = await estimateCost(c, creator.publicKey, w.ixs, [w.curve, curveTokenVaultPda(w.curve), curveSolVaultPda(w.curve), ataW]);
  if (!est.ok) throw new Error(`wizard estimate: ${est.detail} ${est.logs.join(" | ")}`);
  console.log(`      estimate: fee ${est.feeLamports} + rent ${est.rentLamports} = ${est.totalLamports} lamports (${est.units} CU)`);
  const w0 = await c.getBalance(creator.publicKey, "confirmed");
  await step("W: create curve from the wizard plan", w.ixs, [creator]);
  const actual = w0 - (await c.getBalance(creator.publicKey, "confirmed"));
  console.log(`      actual SOL spent by the creator: ${actual} lamports`);
  check("W: the pre-signing estimate equals what the creator actually paid", actual === est.totalLamports);
  }

  if (want("lock")) {
  // ------------------------------------------------------------------ Lock
  console.log("\n## Token lock — tranche vesting\n");
  const mintB = await newToken("lock");
  const nowL = await slot();
  const rest = (await balance(creator.publicKey, mintB)) / 10n;
  const first = rest / 4n, second = rest - first;
  const L = buildCreateLock({
    funder: creator.publicKey, mint: mintB, tokenProgram: TOKEN_PROGRAM_ID,
    args: { lockId: BigInt(nowL), category: "team", beneficiary: buyer.publicKey, total: rest, startTs: 0, cliffTs: 0, endTs: 0, tranches: [{ ts: nowL + 40, amount: first }, { ts: nowL + 86_400, amount: second }] },
  });
  await step("lock: creator locks 100M tokens (25% after 40s, 75% after a day) for the buyer", L.ixs, [creator]);
  console.log(`      lock ${addr(L.lock)}`);
  let lock = decodeTokenLock(L.lock, (await c.getAccountInfo(L.lock))!.data)!;
  check("lock: schedule stored as sent", lock.total === rest && lock.tranches.length === 2 && lock.category === "team");
  check("lock: claim by a wallet that is not the beneficiary refused", await refused("stranger claim", buildClaimLock({ beneficiary: migrator.publicKey, lock, tokenProgram: TOKEN_PROGRAM_ID }), [migrator], "NotBeneficiary"));
  const lw = nowL + 42 - (await slot());
  if (lw > 0) { console.log(`      waiting ${lw}s for the first tranche`); await sleep(lw * 1000); }
  await step("lock: beneficiary claims the first tranche", buildClaimLock({ beneficiary: buyer.publicKey, lock, tokenProgram: TOKEN_PROGRAM_ID }), [buyer]);
  lock = decodeTokenLock(L.lock, (await c.getAccountInfo(L.lock))!.data)!;
  check("lock: exactly the first tranche released", lock.claimed === first && (await balance(buyer.publicKey, mintB)) === first);
  check("lock: second claim refused (next tranche not due)", await refused("early second claim", buildClaimLock({ beneficiary: buyer.publicKey, lock, tokenProgram: TOKEN_PROGRAM_ID }), [buyer], "NothingToClaim"));
  }
  } finally {
  // Throwaway keys hand their SOL back even when a step failed.
  for (const [name, k] of [["buyer", buyer], ["migrator", migrator], ["treasury", treasury]] as const) {
    const left = await c.getBalance(k.publicKey);
    if (left > 10_000) await step(`return ${name} SOL`, [SystemProgram.transfer({ fromPubkey: k.publicKey, toPubkey: creator.publicKey, lamports: left - 5000 })], [k]).catch(() => console.log("      (some SOL stays as token-account rent)"));
  }
  }
  console.log(`\ncreator balance after: ${(await c.getBalance(creator.publicKey)) / 1e9} SOL`);
  console.log(failed ? "\nRESULT: FAIL" : "\nRESULT: PASS");
  if (failed) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
export type { CurveState };
