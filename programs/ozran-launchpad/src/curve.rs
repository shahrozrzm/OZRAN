//! Bonding-curve launches: trade a token against SOL on a constant-product curve, graduate at a SOL threshold, then
//! move the liquidity into a Raydium CPMM pool in one permissionless instruction.
//!
//! Funds:
//!  * SOL sits in a system-owned PDA (`curve_sol`); tokens in a token account owned by the curve PDA. Only the
//!    instructions below move them: a buy, a sell, the migration into the pool, and (lock mode) the creator's LP
//!    withdrawal after the lock ends.
//!  * There is no admin and no instruction that pauses, seizes or redirects funds. Fees go straight to the platform
//!    treasury and the creator named at creation, capped at 1 % each. A fee that a recipient with no lamports could
//!    not receive (below the rent-exempt minimum) waits in the SOL vault and reaches the creator at migration, so an
//!    emptied wallet never blocks trading.
//!
//! Protections enforced on chain: start time, per-transaction buy and sell caps, a maximum wallet holding, and during
//! the launch-protection window a per-wallet buy cap, one buy per wallet per slot and (optionally) no selling.
//! A determined bot can still use many wallets; these limits raise its cost, they do not make sniping impossible.
//!
//! Migration: anyone may call `migrate` once the curve graduates. The pool opens at the curve's final price (tokens
//! not needed for that are burned), the LP tokens are burned or held by the program until the creator's lock ends,
//! and whatever is left of the migration reserve after pool-creation costs goes to the creator.
//! Status: NOT AUDITED. Devnet only until an independent audit is complete.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{instruction::{AccountMeta, Instruction}, program::invoke_signed, program_pack::Pack};
use anchor_lang::system_program::{self, Transfer as SysTransfer};
use anchor_spl::associated_token::{self, AssociatedToken};
use anchor_spl::token::{self, spl_token, Burn, CloseAccount, Mint, SyncNative, Token, TokenAccount, TransferChecked};

use crate::curve_math::{self as cm, Reserves};
use crate::errors::CurveError;

pub const CURVE_SEED: &[u8] = b"curve";
pub const CURVE_SOL_SEED: &[u8] = b"curve_sol";
pub const CURVE_TOKENS_SEED: &[u8] = b"curve_tokens";
pub const POSITION_SEED: &[u8] = b"position";

pub const CPMM_DEVNET: Pubkey = pubkey!("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb");
pub const CPMM_MAINNET: Pubkey = pubkey!("CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C");
/// Where the platform fee of every new curve goes; nothing else is accepted (LP-2). This is the test treasury of the
/// Devnet site. BEFORE A MAINNET BUILD: replace it with the address of the multisig vault, here and in
/// src/lib/launchpad/curve.ts. Curves that exist already keep the address they were created with.
pub const PLATFORM_TREASURY: Pubkey = pubkey!("DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5");
/// sha256("global:initialize")[..8] of the Raydium CPMM program.
const CPMM_INITIALIZE: [u8; 8] = [175, 175, 109, 31, 13, 152, 155, 237];

/// Pool creation costs about 0.15 SOL (Raydium's fee) plus ~0.05 SOL of account rent; the reserve covers it.
pub const MIN_MIGRATION_RESERVE: u64 = 200_000_000;
/// The pool must receive at least 0.1 SOL.
pub const MIN_POOL_SOL: u64 = 100_000_000;
pub const MAX_PROTECTION_SECONDS: i64 = 24 * 3600;
pub const MAX_START_DELAY: i64 = 30 * 24 * 3600;
pub const START_SKEW: i64 = 600;
pub const MIN_LP_LOCK_SECONDS: i64 = 24 * 3600;
pub const MAX_LP_LOCK_SECONDS: i64 = 10 * 365 * 24 * 3600;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum CurveStatus {
    Trading,
    Graduated,
    Migrated,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum LpMode {
    /// LP tokens are burned at migration: the liquidity can never be withdrawn.
    Burn,
    /// LP tokens stay with the program until `lp_unlock_ts`, then only the creator may withdraw them.
    Lock,
}

#[account]
#[derive(InitSpace)]
pub struct Curve {
    pub creator: Pubkey,
    pub mint: Pubkey,
    pub platform_treasury: Pubkey,
    pub cpmm_program: Pubkey,
    pub amm_config: Pubkey,
    /// Initial virtual reserves (they set the starting price).
    pub virtual_sol: u64,
    pub virtual_token: u64,
    /// Current virtual reserves.
    pub vs: u64,
    pub vt: u64,
    /// SOL held for the curve (excludes the vault's rent) and tokens still for sale.
    pub real_sol: u64,
    pub real_token: u64,
    pub curve_supply: u64,
    pub migration_tokens: u64,
    pub graduation_sol: u64,
    pub migration_reserve: u64,
    pub platform_fee_bps: u16,
    pub creator_fee_bps: u16,
    /// 0 = no limit.
    pub max_buy_sol: u64,
    pub max_sell_tokens: u64,
    pub max_wallet_tokens: u64,
    pub start_ts: i64,
    pub protection_end_ts: i64,
    /// Per-wallet SOL cap during the protection window (0 = none).
    pub protection_max_buy_sol: u64,
    pub protection_no_sell: bool,
    pub protection_one_buy_per_slot: bool,
    pub lp_mode: LpMode,
    pub lp_lock_seconds: i64,
    pub status: CurveStatus,
    pub created_ts: i64,
    pub graduated_ts: i64,
    pub migrated_ts: i64,
    pub pool: Pubkey,
    pub lp_mint: Pubkey,
    pub lp_amount: u64,
    pub lp_unlock_ts: i64,
    pub lp_withdrawn: bool,
    pub pool_sol: u64,
    pub pool_tokens: u64,
    pub burned_tokens: u64,
    pub buys: u64,
    pub sells: u64,
    pub volume_sol: u64,
    pub bump: u8,
    pub sol_vault_bump: u8,
    pub token_vault_bump: u8,
}

impl Curve {
    pub fn reserves(&self) -> Reserves {
        Reserves { vs: self.vs, vt: self.vt, real_sol: self.real_sol, real_token: self.real_token }
    }
    fn set_reserves(&mut self, r: Reserves) {
        self.vs = r.vs;
        self.vt = r.vt;
        self.real_sol = r.real_sol;
        self.real_token = r.real_token;
    }
    /// Buys stop exactly at the threshold; running out of tokens first cannot happen (checked at creation) but would
    /// also end trading.
    pub fn graduation_reached(&self) -> bool {
        self.real_sol >= self.graduation_sol || self.real_token == 0
    }
}

/// One per (curve, wallet): what the wallet bought and sold, for the per-wallet limits and for analytics.
#[account]
#[derive(InitSpace)]
pub struct Position {
    pub curve: Pubkey,
    pub owner: Pubkey,
    pub sol_spent: u64,
    pub sol_received: u64,
    pub tokens_bought: u64,
    pub tokens_sold: u64,
    pub protection_sol: u64,
    pub last_buy_slot: u64,
    pub buys: u32,
    pub sells: u32,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreateCurveArgs {
    pub virtual_sol: u64,
    pub virtual_token: u64,
    pub curve_supply: u64,
    pub migration_tokens: u64,
    pub graduation_sol: u64,
    pub migration_reserve: u64,
    pub platform_fee_bps: u16,
    pub creator_fee_bps: u16,
    pub max_buy_sol: u64,
    pub max_sell_tokens: u64,
    pub max_wallet_tokens: u64,
    pub start_ts: i64,
    pub protection_seconds: i64,
    pub protection_max_buy_sol: u64,
    pub protection_no_sell: bool,
    pub protection_one_buy_per_slot: bool,
    pub lp_mode: LpMode,
    pub lp_lock_seconds: i64,
}

/// Every check `create_curve` runs; mirrored in src/lib/launchpad/curve.ts so the creator sees problems before signing.
pub fn validate_curve_args(a: &CreateCurveArgs, now: i64) -> Result<()> {
    require!(a.platform_fee_bps <= cm::MAX_FEE_BPS && a.creator_fee_bps <= cm::MAX_FEE_BPS, CurveError::FeeTooHigh);
    require!(a.virtual_sol > 0 && a.curve_supply > 0 && a.migration_tokens > 0, CurveError::InvalidCurveParams);
    require!(a.virtual_token > a.curve_supply, CurveError::InvalidCurveParams);
    require!(a.curve_supply.checked_add(a.migration_tokens).is_some(), CurveError::InvalidCurveParams);
    require!(a.migration_reserve >= MIN_MIGRATION_RESERVE, CurveError::InvalidCurveParams);
    require!(a.graduation_sol >= a.migration_reserve.saturating_add(MIN_POOL_SOL), CurveError::InvalidCurveParams);
    // The SOL threshold must be reachable before the curve sells out, so graduation always has enough SOL for the pool.
    let tokens_at_threshold = cm::tokens_for_sol(a.virtual_sol, a.virtual_token, a.graduation_sol).map_err(CurveError::from)?;
    require!(tokens_at_threshold <= a.curve_supply, CurveError::InvalidCurveParams);
    let need = cm::required_migration_tokens(a.virtual_sol, a.virtual_token, a.graduation_sol, a.migration_reserve)
        .map_err(CurveError::from)?;
    require!(a.migration_tokens >= need, CurveError::InvalidCurveParams);
    require!(a.start_ts >= now - START_SKEW && a.start_ts <= now + MAX_START_DELAY, CurveError::InvalidCurveParams);
    require!((0..=MAX_PROTECTION_SECONDS).contains(&a.protection_seconds), CurveError::InvalidCurveParams);
    if a.lp_mode == LpMode::Lock {
        require!((MIN_LP_LOCK_SECONDS..=MAX_LP_LOCK_SECONDS).contains(&a.lp_lock_seconds), CurveError::InvalidCurveParams);
    }
    Ok(())
}

fn sys_transfer<'info>(system: &AccountInfo<'info>, from: &AccountInfo<'info>, to: &AccountInfo<'info>, lamports: u64, signer: Option<&[&[&[u8]]]>) -> Result<()> {
    if lamports == 0 {
        return Ok(());
    }
    let accts = SysTransfer { from: from.clone(), to: to.clone() };
    match signer {
        Some(s) => system_program::transfer(CpiContext::new_with_signer(system.clone(), accts, s), lamports),
        None => system_program::transfer(CpiContext::new(system.clone(), accts), lamports),
    }
}

/// A fee recipient that holds no lamports cannot receive less than the rent-exempt minimum (the runtime refuses to
/// create an account below it). Such a fee is kept in the SOL vault instead, so an emptied creator wallet (or an
/// unfunded treasury) can never block trading. Kept lamports sit above `real_sol` and go to the creator with the rest
/// of the reserve at migration.
fn deliverable(to: &AccountInfo, fee: u64, rent_min: u64) -> bool {
    to.lamports() > 0 || fee >= rent_min
}

// ---------------------------------------------------------------- handlers

pub fn create_curve_handler(ctx: Context<CreateCurve>, args: CreateCurveArgs) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    validate_curve_args(&args, now)?;
    let deposit = args.curve_supply + args.migration_tokens;
    token::transfer_checked(
        CpiContext::new(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.creator_token_account.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.token_vault.to_account_info(),
            authority: ctx.accounts.creator.to_account_info(),
        }),
        deposit,
        ctx.accounts.mint.decimals,
    )?;
    // The SOL vault holds exactly rent + real_sol: fund the rent now so the first buy can be any size.
    let rent = Rent::get()?.minimum_balance(0);
    let have = ctx.accounts.sol_vault.lamports();
    sys_transfer(&ctx.accounts.system_program.to_account_info(), &ctx.accounts.creator.to_account_info(), &ctx.accounts.sol_vault.to_account_info(), rent.saturating_sub(have), None)?;

    let c = &mut ctx.accounts.curve;
    c.creator = ctx.accounts.creator.key();
    c.mint = ctx.accounts.mint.key();
    c.platform_treasury = ctx.accounts.platform_treasury.key();
    c.cpmm_program = ctx.accounts.cpmm_program.key();
    c.amm_config = ctx.accounts.amm_config.key();
    c.virtual_sol = args.virtual_sol;
    c.virtual_token = args.virtual_token;
    c.vs = args.virtual_sol;
    c.vt = args.virtual_token;
    c.real_sol = 0;
    c.real_token = args.curve_supply;
    c.curve_supply = args.curve_supply;
    c.migration_tokens = args.migration_tokens;
    c.graduation_sol = args.graduation_sol;
    c.migration_reserve = args.migration_reserve;
    c.platform_fee_bps = args.platform_fee_bps;
    c.creator_fee_bps = args.creator_fee_bps;
    c.max_buy_sol = args.max_buy_sol;
    c.max_sell_tokens = args.max_sell_tokens;
    c.max_wallet_tokens = args.max_wallet_tokens;
    c.start_ts = args.start_ts;
    c.protection_end_ts = args.start_ts + args.protection_seconds;
    c.protection_max_buy_sol = args.protection_max_buy_sol;
    c.protection_no_sell = args.protection_no_sell;
    c.protection_one_buy_per_slot = args.protection_one_buy_per_slot;
    c.lp_mode = args.lp_mode;
    c.lp_lock_seconds = if args.lp_mode == LpMode::Lock { args.lp_lock_seconds } else { 0 };
    c.status = CurveStatus::Trading;
    c.created_ts = now;
    c.bump = ctx.bumps.curve;
    c.sol_vault_bump = ctx.bumps.sol_vault;
    c.token_vault_bump = ctx.bumps.token_vault;
    emit!(CurveCreated {
        curve: c.key(), creator: c.creator, mint: c.mint, virtual_sol: c.virtual_sol, virtual_token: c.virtual_token,
        curve_supply: c.curve_supply, migration_tokens: c.migration_tokens, graduation_sol: c.graduation_sol,
        platform_fee_bps: c.platform_fee_bps, creator_fee_bps: c.creator_fee_bps, start_ts: c.start_ts,
        protection_end_ts: c.protection_end_ts, lp_mode: c.lp_mode, lp_lock_seconds: c.lp_lock_seconds,
    });
    Ok(())
}

pub fn buy_handler(ctx: Context<Trade>, max_sol: u64, min_tokens_out: u64) -> Result<()> {
    let clock = Clock::get()?;
    let now = clock.unix_timestamp;
    let curve = &ctx.accounts.curve;
    require!(curve.status == CurveStatus::Trading, CurveError::NotTrading);
    require!(now >= curve.start_ts, CurveError::TradingNotStarted);
    let room = curve.graduation_sol.saturating_sub(curve.real_sol);
    let q = cm::quote_buy(curve.reserves(), max_sol, curve.platform_fee_bps, curve.creator_fee_bps, room).map_err(CurveError::from)?;
    require!(q.tokens_out >= min_tokens_out, CurveError::Slippage);
    require!(curve.max_buy_sol == 0 || q.sol_in <= curve.max_buy_sol, CurveError::MaxBuyExceeded);
    let held = ctx.accounts.trader_token_account.amount;
    require!(curve.max_wallet_tokens == 0 || held.saturating_add(q.tokens_out) <= curve.max_wallet_tokens, CurveError::MaxWalletExceeded);

    let pos = &mut ctx.accounts.position;
    if pos.curve == Pubkey::default() {
        pos.curve = curve.key();
        pos.owner = ctx.accounts.trader.key();
        pos.bump = ctx.bumps.position;
    }
    let protected = now < curve.protection_end_ts;
    if protected {
        if curve.protection_max_buy_sol > 0 {
            require!(pos.protection_sol.saturating_add(q.sol_in) <= curve.protection_max_buy_sol, CurveError::ProtectionWalletLimit);
        }
        if curve.protection_one_buy_per_slot {
            require!(pos.buys == 0 || pos.last_buy_slot != clock.slot, CurveError::OneBuyPerSlot);
        }
        pos.protection_sol = pos.protection_sol.saturating_add(q.sol_in);
    }

    let system = ctx.accounts.system_program.to_account_info();
    let trader = ctx.accounts.trader.to_account_info();
    sys_transfer(&system, &trader, &ctx.accounts.sol_vault.to_account_info(), q.sol_in, None)?;
    let rent_min = Rent::get()?.minimum_balance(0);
    for (to, fee) in [(ctx.accounts.platform_treasury.to_account_info(), q.platform_fee), (ctx.accounts.creator.to_account_info(), q.creator_fee)] {
        let dest = if deliverable(&to, fee, rent_min) { to } else { ctx.accounts.sol_vault.to_account_info() };
        sys_transfer(&system, &trader, &dest, fee, None)?;
    }

    let mint_key = curve.mint;
    let seeds: &[&[u8]] = &[CURVE_SEED, mint_key.as_ref(), &[curve.bump]];
    token::transfer_checked(
        CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.token_vault.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.trader_token_account.to_account_info(),
            authority: ctx.accounts.curve.to_account_info(),
        }, &[seeds]),
        q.tokens_out,
        ctx.accounts.mint.decimals,
    )?;

    pos.sol_spent = pos.sol_spent.saturating_add(q.total_cost);
    pos.tokens_bought = pos.tokens_bought.saturating_add(q.tokens_out);
    pos.last_buy_slot = clock.slot;
    pos.buys = pos.buys.saturating_add(1);

    let c = &mut ctx.accounts.curve;
    c.set_reserves(q.after);
    c.buys += 1;
    c.volume_sol = c.volume_sol.saturating_add(q.sol_in);
    emit!(Traded {
        curve: c.key(), trader: pos.owner, is_buy: true, sol_amount: q.sol_in, token_amount: q.tokens_out,
        platform_fee: q.platform_fee, creator_fee: q.creator_fee, vs: c.vs, vt: c.vt, real_sol: c.real_sol, real_token: c.real_token, ts: now,
    });
    if c.graduation_reached() {
        c.status = CurveStatus::Graduated;
        c.graduated_ts = now;
        emit!(CurveGraduated { curve: c.key(), real_sol: c.real_sol, real_token: c.real_token, ts: now });
    }
    Ok(())
}

pub fn sell_handler(ctx: Context<Trade>, tokens_in: u64, min_sol_out: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let curve = &ctx.accounts.curve;
    require!(curve.status == CurveStatus::Trading, CurveError::NotTrading);
    require!(now >= curve.start_ts, CurveError::TradingNotStarted);
    require!(!(curve.protection_no_sell && now < curve.protection_end_ts), CurveError::SellLocked);
    require!(curve.max_sell_tokens == 0 || tokens_in <= curve.max_sell_tokens, CurveError::MaxSellExceeded);
    let q = cm::quote_sell(curve.reserves(), tokens_in, curve.platform_fee_bps, curve.creator_fee_bps).map_err(CurveError::from)?;
    require!(q.sol_out_net >= min_sol_out, CurveError::Slippage);

    token::transfer_checked(
        CpiContext::new(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.trader_token_account.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.token_vault.to_account_info(),
            authority: ctx.accounts.trader.to_account_info(),
        }),
        tokens_in,
        ctx.accounts.mint.decimals,
    )?;
    let curve_key = curve.key();
    let seeds: &[&[u8]] = &[CURVE_SOL_SEED, curve_key.as_ref(), &[curve.sol_vault_bump]];
    let system = ctx.accounts.system_program.to_account_info();
    let vault = ctx.accounts.sol_vault.to_account_info();
    sys_transfer(&system, &vault, &ctx.accounts.trader.to_account_info(), q.sol_out_net, Some(&[seeds]))?;
    let rent_min = Rent::get()?.minimum_balance(0);
    for (to, fee) in [(ctx.accounts.platform_treasury.to_account_info(), q.platform_fee), (ctx.accounts.creator.to_account_info(), q.creator_fee)] {
        // An undeliverable fee simply stays in the vault (see `deliverable`).
        if deliverable(&to, fee, rent_min) {
            sys_transfer(&system, &vault, &to, fee, Some(&[seeds]))?;
        }
    }
    // Invariant: the vault keeps its rent plus every lamport the curve still owes.
    require!(ctx.accounts.sol_vault.lamports() >= rent_min + q.after.real_sol, CurveError::InsufficientReserves);

    let pos = &mut ctx.accounts.position;
    if pos.curve == Pubkey::default() {
        pos.curve = curve_key;
        pos.owner = ctx.accounts.trader.key();
        pos.bump = ctx.bumps.position;
    }
    pos.sol_received = pos.sol_received.saturating_add(q.sol_out_net);
    pos.tokens_sold = pos.tokens_sold.saturating_add(tokens_in);
    pos.sells = pos.sells.saturating_add(1);

    let c = &mut ctx.accounts.curve;
    c.set_reserves(q.after);
    c.sells += 1;
    c.volume_sol = c.volume_sol.saturating_add(q.sol_out_gross);
    emit!(Traded {
        curve: c.key(), trader: pos.owner, is_buy: false, sol_amount: q.sol_out_gross, token_amount: tokens_in,
        platform_fee: q.platform_fee, creator_fee: q.creator_fee, vs: c.vs, vt: c.vt, real_sol: c.real_sol, real_token: c.real_token, ts: now,
    });
    Ok(())
}

pub fn migrate_handler(ctx: Context<Migrate>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let a = &ctx.accounts;
    let curve = &a.curve;
    require!(curve.status != CurveStatus::Migrated, CurveError::AlreadyMigrated);
    require!(curve.status == CurveStatus::Graduated, CurveError::NotGraduated);

    let curve_key = curve.key();
    let mint_key = curve.mint;
    let wsol = spl_token::native_mint::ID;
    let cpmm = curve.cpmm_program;
    // Pool accounts are PDAs of the CPMM program; derive them here so the recorded pool is the real one.
    let (m0, m1) = if mint_key.to_bytes() < wsol.to_bytes() { (mint_key, wsol) } else { (wsol, mint_key) };
    // The pool goes at the canonical CPMM address (config + both mints) when it is free. Anyone holding a few curve
    // tokens can open a pool there first, and Raydium then refuses a second one at that address; so, as Raydium itself
    // allows, a fresh address whose keypair signs this transaction is accepted instead. Either way the CPMM program
    // creates the pool in the call below, funded only by this migration (it refuses an address already in use).
    let canonical_pool = Pubkey::find_program_address(&[b"pool", curve.amm_config.as_ref(), m0.as_ref(), m1.as_ref()], &cpmm).0;
    let pool = a.pool_state.key();
    let pool_signs = a.pool_state.is_signer;
    require!(pool == canonical_pool || pool_signs, CurveError::WrongPoolAccounts);
    let lp_mint = Pubkey::find_program_address(&[b"pool_lp_mint", pool.as_ref()], &cpmm).0;
    require_keys_eq!(a.lp_mint.key(), lp_mint, CurveError::WrongPoolAccounts);
    require_keys_eq!(a.cpmm_authority.key(), Pubkey::find_program_address(&[b"vault_and_lp_mint_auth_seed"], &cpmm).0, CurveError::WrongPoolAccounts);
    require_keys_eq!(a.token_0_vault.key(), Pubkey::find_program_address(&[b"pool_vault", pool.as_ref(), m0.as_ref()], &cpmm).0, CurveError::WrongPoolAccounts);
    require_keys_eq!(a.token_1_vault.key(), Pubkey::find_program_address(&[b"pool_vault", pool.as_ref(), m1.as_ref()], &cpmm).0, CurveError::WrongPoolAccounts);
    require_keys_eq!(a.observation_state.key(), Pubkey::find_program_address(&[b"observation", pool.as_ref()], &cpmm).0, CurveError::WrongPoolAccounts);
    let vault_key = a.sol_vault.key();
    require_keys_eq!(a.vault_token_ata.key(), associated_token::get_associated_token_address(&vault_key, &mint_key), CurveError::WrongPoolAccounts);
    require_keys_eq!(a.vault_wsol_ata.key(), associated_token::get_associated_token_address(&vault_key, &wsol), CurveError::WrongPoolAccounts);
    require_keys_eq!(a.vault_lp_ata.key(), associated_token::get_associated_token_address(&vault_key, &lp_mint), CurveError::WrongPoolAccounts);

    let pool_sol = curve.real_sol.checked_sub(curve.migration_reserve).ok_or(CurveError::CurveMath)?;
    let pool_tokens = cm::pool_tokens(curve.vs, curve.vt, curve.real_sol, curve.migration_reserve).map_err(CurveError::from)?;
    require!(pool_tokens > 0 && pool_tokens <= curve.migration_tokens, CurveError::CurveMath);
    let burn_amount = (curve.migration_tokens - pool_tokens).checked_add(curve.real_token).ok_or(CurveError::CurveMath)?;

    let curve_seeds: &[&[u8]] = &[CURVE_SEED, mint_key.as_ref(), &[curve.bump]];
    let vault_seeds: &[&[u8]] = &[CURVE_SOL_SEED, curve_key.as_ref(), &[curve.sol_vault_bump]];
    let system = a.system_program.to_account_info();
    let token_prog = a.token_program.to_account_info();
    let sol_vault = a.sol_vault.to_account_info();

    // 1. The SOL vault (a system-owned PDA) becomes the pool's creator: give it token and wSOL accounts.
    for (ata, mint) in [(&a.vault_token_ata, &a.mint.to_account_info()), (&a.vault_wsol_ata, &a.wsol_mint.to_account_info())] {
        associated_token::create_idempotent(CpiContext::new_with_signer(a.associated_token_program.to_account_info(), associated_token::Create {
            payer: sol_vault.clone(),
            associated_token: ata.to_account_info(),
            authority: sol_vault.clone(),
            mint: mint.clone(),
            system_program: system.clone(),
            token_program: token_prog.clone(),
        }, &[vault_seeds]))?;
    }
    // 2. Tokens for the pool, and burn everything the pool does not need (unsold curve tokens and excess migration tokens).
    token::transfer_checked(
        CpiContext::new_with_signer(token_prog.clone(), TransferChecked {
            from: a.token_vault.to_account_info(), mint: a.mint.to_account_info(), to: a.vault_token_ata.to_account_info(), authority: a.curve.to_account_info(),
        }, &[curve_seeds]),
        pool_tokens,
        a.mint.decimals,
    )?;
    if burn_amount > 0 {
        token::burn(CpiContext::new_with_signer(token_prog.clone(), Burn {
            mint: a.mint.to_account_info(), from: a.token_vault.to_account_info(), authority: a.curve.to_account_info(),
        }, &[curve_seeds]), burn_amount)?;
    }
    // 3. SOL for the pool, as wSOL.
    sys_transfer(&system, &sol_vault, &a.vault_wsol_ata.to_account_info(), pool_sol, Some(&[vault_seeds]))?;
    token::sync_native(CpiContext::new(token_prog.clone(), SyncNative { account: a.vault_wsol_ata.to_account_info() }))?;

    // 4. Raydium CPMM `initialize(init_amount_0, init_amount_1, open_time = now)`, signed by the SOL vault.
    let (amount0, amount1, ata0, ata1) = if m0 == mint_key {
        (pool_tokens, pool_sol, a.vault_token_ata.to_account_info(), a.vault_wsol_ata.to_account_info())
    } else {
        (pool_sol, pool_tokens, a.vault_wsol_ata.to_account_info(), a.vault_token_ata.to_account_info())
    };
    let (mint0_info, mint1_info) = if m0 == mint_key { (a.mint.to_account_info(), a.wsol_mint.to_account_info()) } else { (a.wsol_mint.to_account_info(), a.mint.to_account_info()) };
    let mut data = CPMM_INITIALIZE.to_vec();
    data.extend_from_slice(&amount0.to_le_bytes());
    data.extend_from_slice(&amount1.to_le_bytes());
    data.extend_from_slice(&0u64.to_le_bytes());
    let infos = vec![
        sol_vault.clone(), a.amm_config.to_account_info(), a.cpmm_authority.to_account_info(), a.pool_state.to_account_info(),
        mint0_info, mint1_info, a.lp_mint.to_account_info(), ata0, ata1, a.vault_lp_ata.to_account_info(),
        a.token_0_vault.to_account_info(), a.token_1_vault.to_account_info(), a.create_pool_fee.to_account_info(), a.observation_state.to_account_info(),
        token_prog.clone(), token_prog.clone(), token_prog.clone(), a.associated_token_program.to_account_info(), system.clone(), a.rent.to_account_info(),
    ];
    let metas = vec![
        AccountMeta::new(vault_key, true), AccountMeta::new_readonly(a.amm_config.key(), false), AccountMeta::new_readonly(a.cpmm_authority.key(), false),
        AccountMeta::new(pool, pool_signs), AccountMeta::new_readonly(m0, false), AccountMeta::new_readonly(m1, false), AccountMeta::new(lp_mint, false),
        AccountMeta::new(infos[7].key(), false), AccountMeta::new(infos[8].key(), false), AccountMeta::new(a.vault_lp_ata.key(), false),
        AccountMeta::new(a.token_0_vault.key(), false), AccountMeta::new(a.token_1_vault.key(), false), AccountMeta::new(a.create_pool_fee.key(), false),
        AccountMeta::new(a.observation_state.key(), false), AccountMeta::new_readonly(token::ID, false), AccountMeta::new_readonly(token::ID, false),
        AccountMeta::new_readonly(token::ID, false), AccountMeta::new_readonly(associated_token::ID, false), AccountMeta::new_readonly(system_program::ID, false),
        AccountMeta::new_readonly(anchor_lang::solana_program::sysvar::rent::ID, false),
    ];
    let mut cpi_infos = infos.clone();
    cpi_infos.push(a.cpmm_program.to_account_info());
    invoke_signed(&Instruction { program_id: cpmm, accounts: metas, data }, &cpi_infos, &[vault_seeds])?;
    require_keys_eq!(*a.pool_state.owner, cpmm, CurveError::WrongPoolAccounts);

    // 5. LP tokens: burn them for good, or keep them here until the lock ends.
    let lp_amount = {
        let d = a.vault_lp_ata.try_borrow_data()?;
        spl_token::state::Account::unpack(&d)?.amount
    };
    require!(lp_amount > 0, CurveError::WrongPoolAccounts);
    let lp_mode = curve.lp_mode;
    if lp_mode == LpMode::Burn {
        token::burn(CpiContext::new_with_signer(token_prog.clone(), Burn {
            mint: a.lp_mint.to_account_info(), from: a.vault_lp_ata.to_account_info(), authority: sol_vault.clone(),
        }, &[vault_seeds]), lp_amount)?;
    }
    // 6. Tokens anyone sent to the helper token account beforehand would stop it from closing: burn them with the rest.
    let extra = {
        let d = a.vault_token_ata.try_borrow_data()?;
        spl_token::state::Account::unpack(&d)?.amount
    };
    if extra > 0 {
        token::burn(CpiContext::new_with_signer(token_prog.clone(), Burn {
            mint: a.mint.to_account_info(), from: a.vault_token_ata.to_account_info(), authority: sol_vault.clone(),
        }, &[vault_seeds]), extra)?;
    }
    let burn_amount = burn_amount.checked_add(extra).ok_or(CurveError::CurveMath)?;
    // 7. Give the now-empty helper accounts' rent and what is left of the reserve to the creator.
    for ata in [&a.vault_token_ata, &a.vault_wsol_ata] {
        token::close_account(CpiContext::new_with_signer(token_prog.clone(), CloseAccount {
            account: ata.to_account_info(), destination: a.creator.to_account_info(), authority: sol_vault.clone(),
        }, &[vault_seeds]))?;
    }
    let keep = Rent::get()?.minimum_balance(0);
    let left = sol_vault.lamports().saturating_sub(keep);
    sys_transfer(&system, &sol_vault, &a.creator.to_account_info(), left, Some(&[vault_seeds]))?;

    let c = &mut ctx.accounts.curve;
    c.status = CurveStatus::Migrated;
    c.migrated_ts = now;
    c.pool = pool;
    c.lp_mint = lp_mint;
    c.lp_amount = lp_amount;
    c.lp_unlock_ts = if lp_mode == LpMode::Lock { now.saturating_add(c.lp_lock_seconds) } else { 0 };
    c.pool_sol = pool_sol;
    c.pool_tokens = pool_tokens;
    c.burned_tokens = burn_amount;
    c.real_sol = 0;
    c.real_token = 0;
    emit!(CurveMigrated {
        curve: c.key(), pool, lp_mint, lp_amount, lp_burned: lp_mode == LpMode::Burn, lp_unlock_ts: c.lp_unlock_ts,
        pool_sol, pool_tokens, burned_tokens: burn_amount, reserve_returned: left, ts: now,
    });
    Ok(())
}

pub fn withdraw_lp_handler(ctx: Context<WithdrawLp>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let c = &ctx.accounts.curve;
    require!(c.status == CurveStatus::Migrated, CurveError::NotGraduated);
    require!(c.lp_mode == LpMode::Lock, CurveError::LiquidityBurned);
    require!(!c.lp_withdrawn, CurveError::NothingToClaim);
    require!(now >= c.lp_unlock_ts, CurveError::StillLocked);
    let curve_key = c.key();
    let seeds: &[&[u8]] = &[CURVE_SOL_SEED, curve_key.as_ref(), &[c.sol_vault_bump]];
    let amount = ctx.accounts.vault_lp_ata.amount;
    token::transfer_checked(
        CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.vault_lp_ata.to_account_info(), mint: ctx.accounts.lp_mint.to_account_info(),
            to: ctx.accounts.creator_lp_account.to_account_info(), authority: ctx.accounts.sol_vault.to_account_info(),
        }, &[seeds]),
        amount,
        ctx.accounts.lp_mint.decimals,
    )?;
    let c = &mut ctx.accounts.curve;
    c.lp_withdrawn = true;
    emit!(LpWithdrawn { curve: c.key(), creator: c.creator, amount, ts: now });
    Ok(())
}

// ---------------------------------------------------------------- accounts

#[derive(Accounts)]
pub struct CreateCurve<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(init, payer = creator, space = 8 + Curve::INIT_SPACE, seeds = [CURVE_SEED, mint.key().as_ref()], bump)]
    pub curve: Box<Account<'info, Curve>>,
    #[account(constraint = mint.mint_authority.is_none() && mint.freeze_authority.is_none() @ CurveError::MintNotFixed)]
    pub mint: Box<Account<'info, Mint>>,
    #[account(init, payer = creator, token::mint = mint, token::authority = curve, seeds = [CURVE_TOKENS_SEED, curve.key().as_ref()], bump)]
    pub token_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [CURVE_SOL_SEED, curve.key().as_ref()], bump)]
    pub sol_vault: SystemAccount<'info>,
    #[account(mut, token::mint = mint, token::authority = creator)]
    pub creator_token_account: Box<Account<'info, TokenAccount>>,
    /// CHECK: receives the platform fee in SOL. Only OZRAN's treasury is accepted (LP-2).
    #[account(address = PLATFORM_TREASURY @ CurveError::WrongTreasury)]
    pub platform_treasury: UncheckedAccount<'info>,
    /// CHECK: must be Raydium's CPMM program (Devnet or Mainnet id).
    #[account(constraint = cpmm_program.key() == CPMM_DEVNET || cpmm_program.key() == CPMM_MAINNET @ CurveError::WrongAmm)]
    pub cpmm_program: UncheckedAccount<'info>,
    /// CHECK: an AMM config account owned by that CPMM program (it sets the pool's fee tier).
    #[account(owner = cpmm_program.key() @ CurveError::WrongAmm)]
    pub amm_config: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Trade<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,
    #[account(mut, has_one = mint, has_one = creator, has_one = platform_treasury)]
    pub curve: Box<Account<'info, Curve>>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut, seeds = [CURVE_SOL_SEED, curve.key().as_ref()], bump = curve.sol_vault_bump)]
    pub sol_vault: SystemAccount<'info>,
    #[account(mut, seeds = [CURVE_TOKENS_SEED, curve.key().as_ref()], bump = curve.token_vault_bump)]
    pub token_vault: Box<Account<'info, TokenAccount>>,
    #[account(init_if_needed, payer = trader, associated_token::mint = mint, associated_token::authority = trader)]
    pub trader_token_account: Box<Account<'info, TokenAccount>>,
    #[account(init_if_needed, payer = trader, space = 8 + Position::INIT_SPACE, seeds = [POSITION_SEED, curve.key().as_ref(), trader.key().as_ref()], bump)]
    pub position: Box<Account<'info, Position>>,
    /// CHECK: checked against curve.platform_treasury (has_one).
    #[account(mut)]
    pub platform_treasury: UncheckedAccount<'info>,
    /// CHECK: checked against curve.creator (has_one).
    #[account(mut)]
    pub creator: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Migrate<'info> {
    /// Anyone may migrate a graduated curve; the caller only pays the transaction fee.
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, has_one = mint, has_one = creator, has_one = cpmm_program, has_one = amm_config)]
    pub curve: Box<Account<'info, Curve>>,
    #[account(mut)]
    pub mint: Box<Account<'info, Mint>>,
    #[account(address = spl_token::native_mint::ID)]
    pub wsol_mint: Box<Account<'info, Mint>>,
    #[account(mut, seeds = [CURVE_SOL_SEED, curve.key().as_ref()], bump = curve.sol_vault_bump)]
    pub sol_vault: SystemAccount<'info>,
    #[account(mut, seeds = [CURVE_TOKENS_SEED, curve.key().as_ref()], bump = curve.token_vault_bump)]
    pub token_vault: Box<Account<'info, TokenAccount>>,
    /// CHECK: associated token account of the SOL vault for the mint (address checked in the handler).
    #[account(mut)]
    pub vault_token_ata: UncheckedAccount<'info>,
    /// CHECK: associated wSOL account of the SOL vault (address checked in the handler).
    #[account(mut)]
    pub vault_wsol_ata: UncheckedAccount<'info>,
    /// CHECK: associated LP account of the SOL vault, created by the CPMM program (address checked in the handler).
    #[account(mut)]
    pub vault_lp_ata: UncheckedAccount<'info>,
    /// CHECK: checked against curve.creator (has_one); receives leftover rent and reserve.
    #[account(mut)]
    pub creator: UncheckedAccount<'info>,
    /// CHECK: checked against curve.cpmm_program (has_one).
    pub cpmm_program: UncheckedAccount<'info>,
    /// CHECK: checked against curve.amm_config (has_one).
    pub amm_config: UncheckedAccount<'info>,
    /// CHECK: CPMM PDA, checked in the handler.
    pub cpmm_authority: UncheckedAccount<'info>,
    /// CHECK: the canonical CPMM pool PDA, or a fresh address that signs (checked in the handler); created by the CPMM program.
    #[account(mut)]
    pub pool_state: UncheckedAccount<'info>,
    /// CHECK: CPMM LP mint PDA, checked in the handler.
    #[account(mut)]
    pub lp_mint: UncheckedAccount<'info>,
    /// CHECK: CPMM vault PDA, checked in the handler.
    #[account(mut)]
    pub token_0_vault: UncheckedAccount<'info>,
    /// CHECK: CPMM vault PDA, checked in the handler.
    #[account(mut)]
    pub token_1_vault: UncheckedAccount<'info>,
    /// CHECK: Raydium's pool-creation fee receiver; the CPMM program checks it.
    #[account(mut)]
    pub create_pool_fee: UncheckedAccount<'info>,
    /// CHECK: CPMM observation PDA, checked in the handler.
    #[account(mut)]
    pub observation_state: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct WithdrawLp<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(mut, has_one = creator @ crate::errors::LaunchpadError::Unauthorized, has_one = lp_mint)]
    pub curve: Box<Account<'info, Curve>>,
    pub lp_mint: Box<Account<'info, Mint>>,
    #[account(seeds = [CURVE_SOL_SEED, curve.key().as_ref()], bump = curve.sol_vault_bump)]
    pub sol_vault: SystemAccount<'info>,
    #[account(mut, associated_token::mint = lp_mint, associated_token::authority = sol_vault)]
    pub vault_lp_ata: Box<Account<'info, TokenAccount>>,
    #[account(init_if_needed, payer = creator, associated_token::mint = lp_mint, associated_token::authority = creator)]
    pub creator_lp_account: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

// ---------------------------------------------------------------- events

#[event]
pub struct CurveCreated {
    pub curve: Pubkey, pub creator: Pubkey, pub mint: Pubkey, pub virtual_sol: u64, pub virtual_token: u64, pub curve_supply: u64,
    pub migration_tokens: u64, pub graduation_sol: u64, pub platform_fee_bps: u16, pub creator_fee_bps: u16, pub start_ts: i64,
    pub protection_end_ts: i64, pub lp_mode: LpMode, pub lp_lock_seconds: i64,
}
#[event]
pub struct Traded {
    pub curve: Pubkey, pub trader: Pubkey, pub is_buy: bool, pub sol_amount: u64, pub token_amount: u64, pub platform_fee: u64,
    pub creator_fee: u64, pub vs: u64, pub vt: u64, pub real_sol: u64, pub real_token: u64, pub ts: i64,
}
#[event]
pub struct CurveGraduated { pub curve: Pubkey, pub real_sol: u64, pub real_token: u64, pub ts: i64 }
#[event]
pub struct CurveMigrated {
    pub curve: Pubkey, pub pool: Pubkey, pub lp_mint: Pubkey, pub lp_amount: u64, pub lp_burned: bool, pub lp_unlock_ts: i64,
    pub pool_sol: u64, pub pool_tokens: u64, pub burned_tokens: u64, pub reserve_returned: u64, pub ts: i64,
}
#[event]
pub struct LpWithdrawn { pub curve: Pubkey, pub creator: Pubkey, pub amount: u64, pub ts: i64 }
