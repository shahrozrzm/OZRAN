/**
 * Raydium CPMM (constant-product AMM) on Solana **Devnet**: pool lookup, quotes, and instruction
 * builders for creating a SOL/token pool and swapping against it.
 *
 * Only builds unsigned instructions. The connected wallet signs, after the user reviews and
 * confirms. Addresses and account layouts are those of Raydium's public `raydium-cp-swap` program,
 * as published in `@raydium-io/raydium-sdk-v2` (DEVNET_PROGRAM_ID). Jupiter has no Devnet
 * liquidity, which is why Devnet trading goes straight to the pool program.
 */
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
  createCloseAccountInstruction,
  createSyncNativeInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

export const CPMM_DEVNET = {
  programId: new PublicKey("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb"),
  /** Receives the one-time pool creation fee set in the AMM config (paid in Devnet SOL). */
  createPoolFeeAccount: new PublicKey("3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy"),
};

const FEE_DENOMINATOR = 1_000_000n;
const DISC = {
  initialize: Uint8Array.from([175, 175, 109, 31, 13, 152, 155, 237]),
  swapBaseInput: Uint8Array.from([143, 190, 90, 218, 196, 30, 51, 222]),
};

const pda = (seeds: (Buffer | Uint8Array)[]) => PublicKey.findProgramAddressSync(seeds, CPMM_DEVNET.programId)[0];
export const cpmmAuthority = () => pda([Buffer.from("vault_and_lp_mint_auth_seed")]);
export function cpmmConfigAddress(index: number) {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(index);
  return pda([Buffer.from("amm_config"), b]);
}
export const cpmmPoolAddress = (config: PublicKey, mint0: PublicKey, mint1: PublicKey) => pda([Buffer.from("pool"), config.toBuffer(), mint0.toBuffer(), mint1.toBuffer()]);
export const cpmmLpMint = (pool: PublicKey) => pda([Buffer.from("pool_lp_mint"), pool.toBuffer()]);
export const cpmmVault = (pool: PublicKey, mint: PublicKey) => pda([Buffer.from("pool_vault"), pool.toBuffer(), mint.toBuffer()]);
export const cpmmObservation = (pool: PublicKey) => pda([Buffer.from("observation"), pool.toBuffer()]);

/** The program requires token_0 < token_1, compared byte-wise. */
export function sortMints(a: PublicKey, b: PublicKey): [PublicKey, PublicKey] {
  return Buffer.compare(a.toBuffer(), b.toBuffer()) < 0 ? [a, b] : [b, a];
}

export type CpmmConfig = { address: PublicKey; tradeFeeRate: bigint; protocolFeeRate: bigint; fundFeeRate: bigint; createPoolFee: bigint; creatorFeeRate: bigint; disableCreatePool: boolean };
export function decodeConfig(address: PublicKey, d: Uint8Array): CpmmConfig {
  const b = Buffer.from(d);
  return {
    address,
    disableCreatePool: b[9] !== 0,
    tradeFeeRate: b.readBigUInt64LE(12),
    protocolFeeRate: b.readBigUInt64LE(20),
    fundFeeRate: b.readBigUInt64LE(28),
    createPoolFee: b.readBigUInt64LE(36),
    creatorFeeRate: b.length >= 116 ? b.readBigUInt64LE(108) : 0n,
  };
}

export type CpmmPool = {
  address: PublicKey;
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
  /** Fees owed to the protocol, fund and creator sit in the vaults but are not tradable liquidity. */
  reservedFees0: bigint;
  reservedFees1: bigint;
  openTime: bigint;
  enableCreatorFee: boolean;
};

/** PoolState is `repr(C, packed)`, so fields are read at fixed byte offsets. */
export function decodePool(address: PublicKey, d: Uint8Array): CpmmPool {
  const b = Buffer.from(d);
  const pk = (o: number) => new PublicKey(b.subarray(o, o + 32));
  const u64 = (o: number) => b.readBigUInt64LE(o);
  const hasCreatorFees = b.length >= 413;
  return {
    address,
    config: pk(8),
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
    reservedFees0: u64(341) + u64(357) + (hasCreatorFees ? u64(397) : 0n),
    reservedFees1: u64(349) + u64(365) + (hasCreatorFees ? u64(405) : 0n),
    openTime: u64(373),
    enableCreatorFee: hasCreatorFees ? b[390] !== 0 : false,
  };
}

/** All Devnet CPMM pools pairing `mint` with wrapped SOL, deepest first. */
export async function findSolPools(connection: Connection, mint: PublicKey) {
  const [m0, m1] = sortMints(mint, WSOL);
  const accounts = await connection.getProgramAccounts(CPMM_DEVNET.programId, {
    commitment: "confirmed",
    filters: [{ memcmp: { offset: 168, bytes: m0.toBase58() } }, { memcmp: { offset: 200, bytes: m1.toBase58() } }],
  });
  const pools = accounts.map((a) => decodePool(a.pubkey, a.account.data));
  if (!pools.length) return [];
  const states = await Promise.all(pools.map((p) => loadPoolState(connection, p)));
  return states.filter((s) => s !== null).sort((a, b) => (b.reserveSol > a.reserveSol ? 1 : -1));
}

export type PoolState = { pool: CpmmPool; config: CpmmConfig; reserve0: bigint; reserve1: bigint; reserveSol: bigint; reserveToken: bigint; solIs0: boolean };

export async function loadPoolState(connection: Connection, pool: CpmmPool): Promise<PoolState | null> {
  const [cfg, v0, v1] = await connection.getMultipleAccountsInfo([pool.config, pool.vault0, pool.vault1], "confirmed");
  if (!cfg || !v0 || !v1) return null;
  const amount = (d: Uint8Array) => Buffer.from(d).readBigUInt64LE(64);
  const reserve0 = amount(v0.data) - pool.reservedFees0;
  const reserve1 = amount(v1.data) - pool.reservedFees1;
  const solIs0 = pool.mint0.equals(WSOL);
  return {
    pool,
    config: decodeConfig(pool.config, cfg.data),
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
  values.forEach((v, i) => b.writeBigUInt64LE(v, i * 8));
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
  const wsolAta = getAssociatedTokenAddressSync(WSOL, owner, false, TOKEN_PROGRAM_ID);
  const tokenAta = getAssociatedTokenAddressSync(tokenMint, owner, false, tokenProgram);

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
      programId: CPMM_DEVNET.programId,
      keys: [
        { pubkey: owner, isSigner: true, isWritable: false },
        { pubkey: cpmmAuthority(), isSigner: false, isWritable: false },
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
  const pool = cpmmPoolAddress(config.address, mint0, mint1);
  const lpMint = cpmmLpMint(pool);
  const wsolAta = getAssociatedTokenAddressSync(WSOL, owner, false, TOKEN_PROGRAM_ID);
  const tokenAta = getAssociatedTokenAddressSync(tokenMint, owner, false, tokenProgram);
  const lpAta = getAssociatedTokenAddressSync(lpMint, owner, false, TOKEN_PROGRAM_ID);
  const [user0, user1] = solIs0 ? [wsolAta, tokenAta] : [tokenAta, wsolAta];
  const [amount0, amount1] = solIs0 ? [solAmount, tokenAmount] : [tokenAmount, solAmount];

  const ixs: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
    createAssociatedTokenAccountIdempotentInstruction(owner, wsolAta, owner, WSOL, TOKEN_PROGRAM_ID),
    SystemProgram.transfer({ fromPubkey: owner, toPubkey: wsolAta, lamports: solAmount }),
    createSyncNativeInstruction(wsolAta),
    new TransactionInstruction({
      programId: CPMM_DEVNET.programId,
      keys: [
        { pubkey: owner, isSigner: true, isWritable: true },
        { pubkey: config.address, isSigner: false, isWritable: false },
        { pubkey: cpmmAuthority(), isSigner: false, isWritable: false },
        { pubkey: pool, isSigner: false, isWritable: true },
        { pubkey: mint0, isSigner: false, isWritable: false },
        { pubkey: mint1, isSigner: false, isWritable: false },
        { pubkey: lpMint, isSigner: false, isWritable: true },
        { pubkey: user0, isSigner: false, isWritable: true },
        { pubkey: user1, isSigner: false, isWritable: true },
        { pubkey: lpAta, isSigner: false, isWritable: true },
        { pubkey: cpmmVault(pool, mint0), isSigner: false, isWritable: true },
        { pubkey: cpmmVault(pool, mint1), isSigner: false, isWritable: true },
        { pubkey: CPMM_DEVNET.createPoolFeeAccount, isSigner: false, isWritable: true },
        { pubkey: cpmmObservation(pool), isSigner: false, isWritable: true },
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

export async function loadConfig(connection: Connection, index = 0) {
  const address = cpmmConfigAddress(index);
  const info = await connection.getAccountInfo(address, "confirmed");
  return info ? decodeConfig(address, info.data) : null;
}
