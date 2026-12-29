/**
 * Raydium CPMM (constant-product AMM) on Solana Devnet and Mainnet: pool lookup, quotes, and
 * instruction builders for creating a SOL/token pool, swapping against it and burning LP tokens.
 *
 * Only builds unsigned instructions. The connected wallet signs, after the user reviews and
 * confirms. Addresses and account layouts are those of Raydium's public `raydium-cp-swap` program,
 * as published in `@raydium-io/raydium-sdk-v2` (ALL_PROGRAM_ID / DEVNET_PROGRAM_ID). Jupiter has no
 * Devnet liquidity, so Devnet trading goes straight to the pool program; on Mainnet a new pool is
 * also tradable here before aggregators index it.
 */
import { readU64LE, writeU64LE } from "./u64";
import { PRIORITY_MICRO_LAMPORTS, SIGNATURE_LAMPORTS, rentExempt } from "./constants";
import {
  ComputeBudgetProgram,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  TransactionInstruction,
  type Connection,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  NATIVE_MINT as WSOL,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createBurnCheckedInstruction,
  createCloseAccountInstruction,
  createSyncNativeInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

export type CpmmNetwork = "devnet" | "mainnet";
export const CPMM: Record<CpmmNetwork, { programId: PublicKey; createPoolFeeAccount: PublicKey }> = {
  devnet: {
    programId: new PublicKey("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb"),
    /** Receives the one-time pool creation fee set in the AMM config. */
    createPoolFeeAccount: new PublicKey("3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy"),
  },
  mainnet: {
    programId: new PublicKey("CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C"),
    createPoolFeeAccount: new PublicKey("DNXgeM9EiiaAbaWvwjHj9fQQLAX5ZsfHyvmYUNRAdNC8"),
  },
};
/** @deprecated use CPMM.devnet */
export const CPMM_DEVNET = CPMM.devnet;

const FEE_DENOMINATOR = 1_000_000n;
const CREATE_POOL_UNITS = 400_000;
const DISC = {
  initialize: Uint8Array.from([175, 175, 109, 31, 13, 152, 155, 237]),
  swapBaseInput: Uint8Array.from([143, 190, 90, 218, 196, 30, 51, 222]),
};

const pda = (seeds: (Buffer | Uint8Array)[], net: CpmmNetwork) => PublicKey.findProgramAddressSync(seeds, CPMM[net].programId)[0];
export const cpmmAuthority = (net: CpmmNetwork = "devnet") => pda([Buffer.from("vault_and_lp_mint_auth_seed")], net);
export function cpmmConfigAddress(index: number, net: CpmmNetwork = "devnet") {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(index);
  return pda([Buffer.from("amm_config"), b], net);
}
export const cpmmPoolAddress = (config: PublicKey, mint0: PublicKey, mint1: PublicKey, net: CpmmNetwork = "devnet") => pda([Buffer.from("pool"), config.toBuffer(), mint0.toBuffer(), mint1.toBuffer()], net);
export const cpmmLpMint = (pool: PublicKey, net: CpmmNetwork = "devnet") => pda([Buffer.from("pool_lp_mint"), pool.toBuffer()], net);
export const cpmmVault = (pool: PublicKey, mint: PublicKey, net: CpmmNetwork = "devnet") => pda([Buffer.from("pool_vault"), pool.toBuffer(), mint.toBuffer()], net);
export const cpmmObservation = (pool: PublicKey, net: CpmmNetwork = "devnet") => pda([Buffer.from("observation"), pool.toBuffer()], net);

/** The program requires token_0 < token_1, compared byte-wise. */
export function sortMints(a: PublicKey, b: PublicKey): [PublicKey, PublicKey] {
  return Buffer.compare(a.toBuffer(), b.toBuffer()) < 0 ? [a, b] : [b, a];
}

export type CpmmConfig = { network: CpmmNetwork; address: PublicKey; tradeFeeRate: bigint; protocolFeeRate: bigint; fundFeeRate: bigint; createPoolFee: bigint; creatorFeeRate: bigint; disableCreatePool: boolean };
export function decodeConfig(address: PublicKey, d: Uint8Array, network: CpmmNetwork = "devnet"): CpmmConfig {
  const b = Buffer.from(d);
  return {
    network,
    address,
    disableCreatePool: b[9] !== 0,
    tradeFeeRate: readU64LE(b, 12),
    protocolFeeRate: readU64LE(b, 20),
    fundFeeRate: readU64LE(b, 28),
    createPoolFee: readU64LE(b, 36),
    creatorFeeRate: b.length >= 116 ? readU64LE(b, 108) : 0n,
  };
}

export type CpmmPool = {
  network: CpmmNetwork;
  address: PublicKey;
  creator: PublicKey;
  config: PublicKey;
  vault0: PublicKey;
  vault1: PublicKey;
  lpMint: PublicKey;
  mint0: PublicKey;
  mint1: PublicKey;
  program0: PublicKey;
  program1: PublicKey;
  observation: PublicKey;
  status: number;
  decimals0: number;
  decimals1: number;
  lpDecimals: number;
  /** LP tokens the program has issued (minus withdrawals). LP burned with the token program is not subtracted. */
  lpSupply: bigint;
  /** Fees owed to the protocol, fund and creator sit in the vaults but are not tradable liquidity. */
  reservedFees0: bigint;
  reservedFees1: bigint;
  openTime: bigint;
  enableCreatorFee: boolean;
};

/** PoolState is `repr(C, packed)`, so fields are read at fixed byte offsets. */
export function decodePool(address: PublicKey, d: Uint8Array, network: CpmmNetwork = "devnet"): CpmmPool {
  const b = Buffer.from(d);
  const pk = (o: number) => new PublicKey(b.subarray(o, o + 32));
  const u64 = (o: number) => readU64LE(b, o);
  const hasCreatorFees = b.length >= 413;
  return {
    network,
    address,
    config: pk(8),
    creator: pk(40),
    vault0: pk(72),
    vault1: pk(104),
    lpMint: pk(136),
    mint0: pk(168),
    mint1: pk(200),
    program0: pk(232),
    program1: pk(264),
    observation: pk(296),
    status: b[329],
    decimals0: b[331],
    decimals1: b[332],
    lpDecimals: b[330],
    lpSupply: u64(333),
    reservedFees0: u64(341) + u64(357) + (hasCreatorFees ? u64(397) : 0n),
    reservedFees1: u64(349) + u64(365) + (hasCreatorFees ? u64(405) : 0n),
    openTime: u64(373),
    enableCreatorFee: hasCreatorFees ? b[390] !== 0 : false,
  };
}

/** All CPMM pools pairing `mint` with wrapped SOL on the given network, deepest first. */
export async function findSolPools(connection: Connection, mint: PublicKey, net: CpmmNetwork = "devnet") {
  const [m0, m1] = sortMints(mint, WSOL);
  const accounts = await connection.getProgramAccounts(CPMM[net].programId, {
    commitment: "confirmed",
    filters: [{ memcmp: { offset: 168, bytes: m0.toBase58() } }, { memcmp: { offset: 200, bytes: m1.toBase58() } }],
  });
  const pools = accounts.map((a) => decodePool(a.pubkey, a.account.data, net));
  if (!pools.length) return [];
  const states = await Promise.all(pools.map((p) => loadPoolState(connection, p)));
  return states.filter((s) => s !== null).sort((a, b) => (b.reserveSol > a.reserveSol ? 1 : -1));
}

export type PoolState = { pool: CpmmPool; config: CpmmConfig; reserve0: bigint; reserve1: bigint; reserveSol: bigint; reserveToken: bigint; solIs0: boolean };

export async function loadPoolState(connection: Connection, pool: CpmmPool): Promise<PoolState | null> {
  const [cfg, v0, v1] = await connection.getMultipleAccountsInfo([pool.config, pool.vault0, pool.vault1], "confirmed");
  if (!cfg || !v0 || !v1) return null;
  const amount = (d: Uint8Array) => readU64LE(d, 64);
  const reserve0 = amount(v0.data) - pool.reservedFees0;
  const reserve1 = amount(v1.data) - pool.reservedFees1;
  const solIs0 = pool.mint0.equals(WSOL);
  return {
    pool,
    config: decodeConfig(pool.config, cfg.data, pool.network),
    reserve0,
    reserve1,
    reserveSol: solIs0 ? reserve0 : reserve1,
    reserveToken: solIs0 ? reserve1 : reserve0,
    solIs0,
  };
}

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

/**
 * Output of an exact-input swap. When the pool charges a creator fee, it is assumed on both
 * sides so the estimate never overstates what the user receives; `minOut` then applies slippage.
 */
export function quoteExactIn(state: PoolState, side: "buy" | "sell", amountIn: bigint, slippageBps: number) {
  const [reserveIn, reserveOut] = side === "buy" ? [state.reserveSol, state.reserveToken] : [state.reserveToken, state.reserveSol];
  if (amountIn <= 0n || reserveIn <= 0n || reserveOut <= 0n) return null;
  const creatorRate = state.pool.enableCreatorFee ? state.config.creatorFeeRate : 0n;
  const fee = ceilDiv(amountIn * (state.config.tradeFeeRate + creatorRate), FEE_DENOMINATOR);
  const inAfterFee = amountIn - fee;
  if (inAfterFee <= 0n) return null;
  let out = (reserveOut * inAfterFee) / (reserveIn + inAfterFee);
  if (creatorRate) out -= ceilDiv(out * creatorRate, FEE_DENOMINATOR);
  if (out <= 0n) return null;
  const minOut = (out * BigInt(10_000 - slippageBps)) / 10_000n;
  // Price impact: how far the effective price is from the pool's spot price.
  const spotOut = Number(reserveOut) / Number(reserveIn);
  const effOut = Number(out) / Number(amountIn);
  const priceImpactPct = spotOut > 0 ? Math.max(0, (1 - effOut / spotOut) * 100) : 0;
  return { amountIn, out, minOut, fee, priceImpactPct };
}

function u64le(...values: bigint[]) {
  const b = Buffer.alloc(8 * values.length);
  values.forEach((v, i) => writeU64LE(b, v, i * 8));
  return b;
}

/** SOL ⇄ token swap through a CPMM pool. Wraps and unwraps SOL in the same transaction. */
export function buildSwapIxs(args: { owner: PublicKey; state: PoolState; side: "buy" | "sell"; amountIn: bigint; minOut: bigint }) {
  const { owner, state, side, amountIn, minOut } = args;
  const { pool } = state;
  const tokenMint = state.solIs0 ? pool.mint1 : pool.mint0;
  const tokenProgram = state.solIs0 ? pool.program1 : pool.program0;
  const solVault = state.solIs0 ? pool.vault0 : pool.vault1;
  const tokenVault = state.solIs0 ? pool.vault1 : pool.vault0;
  // allowOwnerOffCurve: the owner may be a program-derived wallet (a Swig wallet used by copy-trading automation).
  const wsolAta = getAssociatedTokenAddressSync(WSOL, owner, true, TOKEN_PROGRAM_ID);
  const tokenAta = getAssociatedTokenAddressSync(tokenMint, owner, true, tokenProgram);

  const ixs: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    createAssociatedTokenAccountIdempotentInstruction(owner, wsolAta, owner, WSOL, TOKEN_PROGRAM_ID),
    createAssociatedTokenAccountIdempotentInstruction(owner, tokenAta, owner, tokenMint, tokenProgram),
  ];
  if (side === "buy") ixs.push(SystemProgram.transfer({ fromPubkey: owner, toPubkey: wsolAta, lamports: amountIn }), createSyncNativeInstruction(wsolAta));

  const [inAcc, outAcc, inVault, outVault, inProg, outProg, inMint, outMint] =
    side === "buy"
      ? [wsolAta, tokenAta, solVault, tokenVault, TOKEN_PROGRAM_ID, tokenProgram, WSOL, tokenMint]
      : [tokenAta, wsolAta, tokenVault, solVault, tokenProgram, TOKEN_PROGRAM_ID, tokenMint, WSOL];
  ixs.push(
    new TransactionInstruction({
      programId: CPMM[pool.network].programId,
      keys: [
        { pubkey: owner, isSigner: true, isWritable: false },
        { pubkey: cpmmAuthority(pool.network), isSigner: false, isWritable: false },
        { pubkey: pool.config, isSigner: false, isWritable: false },
        { pubkey: pool.address, isSigner: false, isWritable: true },
        { pubkey: inAcc, isSigner: false, isWritable: true },
        { pubkey: outAcc, isSigner: false, isWritable: true },
        { pubkey: inVault, isSigner: false, isWritable: true },
        { pubkey: outVault, isSigner: false, isWritable: true },
        { pubkey: inProg, isSigner: false, isWritable: false },
        { pubkey: outProg, isSigner: false, isWritable: false },
        { pubkey: inMint, isSigner: false, isWritable: false },
        { pubkey: outMint, isSigner: false, isWritable: false },
        { pubkey: pool.observation, isSigner: false, isWritable: true },
      ],
      data: Buffer.concat([DISC.swapBaseInput, u64le(amountIn, minOut)]),
    }),
  );
  // Unwrap: closing the wrapped-SOL account returns all of its lamports as native SOL.
  ixs.push(createCloseAccountInstruction(wsolAta, owner, owner, [], TOKEN_PROGRAM_ID));
  return ixs;
}

/**
 * Creates a SOL/token pool with the creator's initial liquidity. The initial price is
 * solAmount / tokenAmount. The creator receives LP tokens for the deposit.
 */
export function buildCreatePoolIxs(args: { owner: PublicKey; config: CpmmConfig; tokenMint: PublicKey; tokenProgram: PublicKey; solAmount: bigint; tokenAmount: bigint }) {
  const { owner, config, tokenMint, tokenProgram, solAmount, tokenAmount } = args;
  const [mint0, mint1] = sortMints(tokenMint, WSOL);
  const solIs0 = mint0.equals(WSOL);
  const program0 = solIs0 ? TOKEN_PROGRAM_ID : tokenProgram;
  const program1 = solIs0 ? tokenProgram : TOKEN_PROGRAM_ID;
  const net = config.network;
  const pool = cpmmPoolAddress(config.address, mint0, mint1, net);
  const lpMint = cpmmLpMint(pool, net);
  const wsolAta = getAssociatedTokenAddressSync(WSOL, owner, false, TOKEN_PROGRAM_ID);
  const tokenAta = getAssociatedTokenAddressSync(tokenMint, owner, false, tokenProgram);
  const lpAta = getAssociatedTokenAddressSync(lpMint, owner, false, TOKEN_PROGRAM_ID);
  const [user0, user1] = solIs0 ? [wsolAta, tokenAta] : [tokenAta, wsolAta];
  const [amount0, amount1] = solIs0 ? [solAmount, tokenAmount] : [tokenAmount, solAmount];

  const ixs: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: CREATE_POOL_UNITS }),
    createAssociatedTokenAccountIdempotentInstruction(owner, wsolAta, owner, WSOL, TOKEN_PROGRAM_ID),
    SystemProgram.transfer({ fromPubkey: owner, toPubkey: wsolAta, lamports: solAmount }),
    createSyncNativeInstruction(wsolAta),
    new TransactionInstruction({
      programId: CPMM[net].programId,
      keys: [
        { pubkey: owner, isSigner: true, isWritable: true },
        { pubkey: config.address, isSigner: false, isWritable: false },
        { pubkey: cpmmAuthority(net), isSigner: false, isWritable: false },
        { pubkey: pool, isSigner: false, isWritable: true },
        { pubkey: mint0, isSigner: false, isWritable: false },
        { pubkey: mint1, isSigner: false, isWritable: false },
        { pubkey: lpMint, isSigner: false, isWritable: true },
        { pubkey: user0, isSigner: false, isWritable: true },
        { pubkey: user1, isSigner: false, isWritable: true },
        { pubkey: lpAta, isSigner: false, isWritable: true },
        { pubkey: cpmmVault(pool, mint0, net), isSigner: false, isWritable: true },
        { pubkey: cpmmVault(pool, mint1, net), isSigner: false, isWritable: true },
        { pubkey: CPMM[net].createPoolFeeAccount, isSigner: false, isWritable: true },
        { pubkey: cpmmObservation(pool, net), isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: program0, isSigner: false, isWritable: false },
        { pubkey: program1, isSigner: false, isWritable: false },
        { pubkey: ASSOCIATED_TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([DISC.initialize, u64le(amount0, amount1, 0n)]),
    }),
    createCloseAccountInstruction(wsolAta, owner, owner, [], TOKEN_PROGRAM_ID),
  ];
  return { ixs, pool };
}

/** Bytes of the accounts a new pool opens: the pool, its LP mint, two vaults, the price record and the creator's LP account. */
const POOL_ACCOUNT_SIZES = [637, 82, 165, 165, 4_075, 165];
/** SOL a new pool costs besides the deposit and Raydium's own fee: account deposits plus the network fee. Measured on Mainnet. */
export function poolNetworkCost(net: CpmmNetwork): bigint {
  const priority = net === "mainnet" ? (BigInt(CREATE_POOL_UNITS) * BigInt(PRIORITY_MICRO_LAMPORTS)) / 1_000_000n : 0n;
  return POOL_ACCOUNT_SIZES.reduce((s, n) => s + rentExempt(n), 0n) + SIGNATURE_LAMPORTS + priority;
}

export async function loadConfig(connection: Connection, index = 0, net: CpmmNetwork = "devnet") {
  const address = cpmmConfigAddress(index, net);
  const info = await connection.getAccountInfo(address, "confirmed");
  return info ? decodeConfig(address, info.data, net) : null;
}

/** First AMM config that allows pool creation and has no pool for this pair yet. Fees come from the chain, never hardcoded. */
export async function pickCreateConfig(connection: Connection, tokenMint: PublicKey, net: CpmmNetwork) {
  const [m0, m1] = sortMints(tokenMint, WSOL);
  for (let i = 0; i < 6; i++) {
    const addr = cpmmConfigAddress(i, net);
    const [cfgInfo, poolInfo] = await connection.getMultipleAccountsInfo([addr, cpmmPoolAddress(addr, m0, m1, net)], "confirmed");
    if (!cfgInfo) continue;
    const c = decodeConfig(addr, cfgInfo.data, net);
    if (!poolInfo && !c.disableCreatePool) return c;
  }
  return null;
}

/**
 * Liquidity status read from the chain: LP the program issued vs LP still in circulation.
 * The difference was destroyed with the token program's burn, so that share of the pool's
 * liquidity can never be withdrawn by anyone.
 */
export async function lpStatus(connection: Connection, pool: CpmmPool) {
  const supply = await connection.getTokenSupply(pool.lpMint, "confirmed");
  const circulating = BigInt(supply.value.amount);
  // The program keeps 100 LP units unminted at creation as permanent minimum liquidity; that is not a burn.
  const MIN_LOCKED = 100n;
  const burned = pool.lpSupply > circulating + MIN_LOCKED ? pool.lpSupply - circulating - MIN_LOCKED : 0n;
  const burnedPct = pool.lpSupply > 0n ? Number((burned * 10_000n) / pool.lpSupply) / 100 : 0;
  return { issued: pool.lpSupply, circulating, burned, burnedPct };
}

/** Permanently destroys LP tokens held by `owner`, so that share of the liquidity can never be withdrawn. */
export function buildBurnLpIxs(args: { owner: PublicKey; pool: CpmmPool; amount: bigint }) {
  const lpAta = getAssociatedTokenAddressSync(args.pool.lpMint, args.owner, false, TOKEN_PROGRAM_ID);
  return [createBurnCheckedInstruction(lpAta, args.pool.lpMint, args.owner, args.amount, args.pool.lpDecimals, [], TOKEN_PROGRAM_ID)];
}
