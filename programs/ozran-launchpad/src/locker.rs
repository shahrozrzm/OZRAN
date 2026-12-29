//! Token locks and vesting schedules, enforced on chain.
//!
//! A lock holds `total` tokens of one mint in a vault owned by the lock PDA and releases them to one beneficiary on a
//! fixed schedule:
//!  * linear: nothing before `cliff_ts`, then `total · (now − start) / (end − start)`, everything from `end_ts`
//!    (a plain time lock is start = cliff = end);
//!  * tranches: up to 8 (time, amount) steps, amounts summing to `total`.
//!
//! The schedule, the beneficiary and the amount are fixed at creation: there is no instruction that changes, revokes
//! or cancels a lock, and nobody but the beneficiary can take tokens out, only as they vest.
//! Works for SPL Token and Token-2022 mints (e.g. LP tokens, team or investor allocations); tokens with a transfer fee
//! are refused, because the vault must hold exactly `total`.

use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::errors::CurveError;

pub const LOCK_SEED: &[u8] = b"lock";
pub const LOCK_VAULT_SEED: &[u8] = b"lock_vault";
pub const MAX_TRANCHES: usize = 8;
pub const MAX_LOCK_SECONDS: i64 = 10 * 365 * 24 * 3600;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum LockCategory {
    Liquidity,
    Team,
    Creator,
    Investor,
    Treasury,
    Other,
}

#[account]
#[derive(InitSpace)]
pub struct TokenLock {
    pub funder: Pubkey,
    pub beneficiary: Pubkey,
    pub mint: Pubkey,
    pub lock_id: u64,
    pub category: LockCategory,
    pub total: u64,
    pub claimed: u64,
    pub start_ts: i64,
    pub cliff_ts: i64,
    pub end_ts: i64,
    pub tranche_count: u8,
    pub tranche_ts: [i64; MAX_TRANCHES],
    pub tranche_amount: [u64; MAX_TRANCHES],
    pub created_ts: i64,
    pub bump: u8,
    pub vault_bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreateLockArgs {
    pub lock_id: u64,
    pub category: LockCategory,
    pub beneficiary: Pubkey,
    pub total: u64,
    pub start_ts: i64,
    pub cliff_ts: i64,
    pub end_ts: i64,
    /// Empty for a linear schedule.
    pub tranches: Vec<(i64, u64)>,
}

/// Vested amount at `now` (pure; mirrored in src/lib/launchpad/locker.ts).
pub fn vested_at(total: u64, start: i64, cliff: i64, end: i64, tranches: &[(i64, u64)], now: i64) -> u64 {
    if !tranches.is_empty() {
        return tranches.iter().filter(|(t, _)| *t <= now).map(|(_, a)| *a).sum();
    }
    if now < cliff {
        return 0;
    }
    if now >= end || end == start {
        return total;
    }
    ((total as u128) * ((now - start) as u128) / ((end - start) as u128)) as u64
}

pub fn validate_lock_args(a: &CreateLockArgs, now: i64) -> Result<()> {
    require!(a.total > 0, CurveError::ZeroAmount);
    require!(a.beneficiary != Pubkey::default(), CurveError::InvalidSchedule);
    if a.tranches.is_empty() {
        require!(a.start_ts <= a.cliff_ts && a.cliff_ts <= a.end_ts, CurveError::InvalidSchedule);
        require!(a.end_ts > now && a.end_ts - now <= MAX_LOCK_SECONDS, CurveError::InvalidSchedule);
        require!(a.start_ts >= now - 365 * 24 * 3600, CurveError::InvalidSchedule);
    } else {
        require!(a.tranches.len() <= MAX_TRANCHES, CurveError::InvalidSchedule);
        let mut sum: u64 = 0;
        let mut prev = i64::MIN;
        for (t, amt) in &a.tranches {
            require!(*t > prev && *amt > 0, CurveError::InvalidSchedule);
            prev = *t;
            sum = sum.checked_add(*amt).ok_or(CurveError::CurveMath)?;
        }
        require!(sum == a.total, CurveError::InvalidSchedule);
        require!(prev > now && prev - now <= MAX_LOCK_SECONDS, CurveError::InvalidSchedule);
    }
    Ok(())
}

impl TokenLock {
    pub fn tranches(&self) -> Vec<(i64, u64)> {
        (0..self.tranche_count as usize).map(|i| (self.tranche_ts[i], self.tranche_amount[i])).collect()
    }
    pub fn vested(&self, now: i64) -> u64 {
        vested_at(self.total, self.start_ts, self.cliff_ts, self.end_ts, &self.tranches(), now)
    }
}

pub fn create_lock_handler(ctx: Context<CreateLock>, args: CreateLockArgs) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    validate_lock_args(&args, now)?;
    token_interface::transfer_checked(
        CpiContext::new(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.funder_token_account.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.vault.to_account_info(),
            authority: ctx.accounts.funder.to_account_info(),
        }),
        args.total,
        ctx.accounts.mint.decimals,
    )?;
    ctx.accounts.vault.reload()?;
    require!(ctx.accounts.vault.amount == args.total, CurveError::TransferFeeNotSupported);

    let l = &mut ctx.accounts.lock;
    l.funder = ctx.accounts.funder.key();
    l.beneficiary = args.beneficiary;
    l.mint = ctx.accounts.mint.key();
    l.lock_id = args.lock_id;
    l.category = args.category;
    l.total = args.total;
    l.claimed = 0;
    l.created_ts = now;
    if args.tranches.is_empty() {
        l.start_ts = args.start_ts;
        l.cliff_ts = args.cliff_ts;
        l.end_ts = args.end_ts;
    } else {
        l.start_ts = args.tranches[0].0;
        l.cliff_ts = args.tranches[0].0;
        l.end_ts = args.tranches[args.tranches.len() - 1].0;
        for (i, (t, a)) in args.tranches.iter().enumerate() {
            l.tranche_ts[i] = *t;
            l.tranche_amount[i] = *a;
        }
    }
    l.tranche_count = args.tranches.len() as u8;
    l.bump = ctx.bumps.lock;
    l.vault_bump = ctx.bumps.vault;
    emit!(LockCreated {
        lock: l.key(), funder: l.funder, beneficiary: l.beneficiary, mint: l.mint, category: l.category, total: l.total,
        start_ts: l.start_ts, cliff_ts: l.cliff_ts, end_ts: l.end_ts, tranche_count: l.tranche_count,
    });
    Ok(())
}

pub fn claim_lock_handler(ctx: Context<ClaimLock>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let l = &ctx.accounts.lock;
    let amount = l.vested(now).saturating_sub(l.claimed);
    require!(amount > 0, CurveError::NothingToClaim);
    let id = l.lock_id.to_le_bytes();
    let (funder, mint) = (l.funder, l.mint);
    let seeds: &[&[u8]] = &[LOCK_SEED, funder.as_ref(), mint.as_ref(), &id, &[l.bump]];
    token_interface::transfer_checked(
        CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.vault.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.beneficiary_token_account.to_account_info(),
            authority: ctx.accounts.lock.to_account_info(),
        }, &[seeds]),
        amount,
        ctx.accounts.mint.decimals,
    )?;
    let l = &mut ctx.accounts.lock;
    l.claimed += amount;
    emit!(LockClaimed { lock: l.key(), beneficiary: l.beneficiary, amount, total_claimed: l.claimed, ts: now });
    Ok(())
}

#[derive(Accounts)]
#[instruction(args: CreateLockArgs)]
pub struct CreateLock<'info> {
    #[account(mut)]
    pub funder: Signer<'info>,
    #[account(init, payer = funder, space = 8 + TokenLock::INIT_SPACE,
        seeds = [LOCK_SEED, funder.key().as_ref(), mint.key().as_ref(), &args.lock_id.to_le_bytes()], bump)]
    pub lock: Box<Account<'info, TokenLock>>,
    #[account(mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(init, payer = funder, token::mint = mint, token::authority = lock, token::token_program = token_program,
        seeds = [LOCK_VAULT_SEED, lock.key().as_ref()], bump)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = mint, token::authority = funder, token::token_program = token_program)]
    pub funder_token_account: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClaimLock<'info> {
    #[account(mut)]
    pub beneficiary: Signer<'info>,
    #[account(mut, has_one = beneficiary @ CurveError::NotBeneficiary, has_one = mint)]
    pub lock: Box<Account<'info, TokenLock>>,
    #[account(mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, seeds = [LOCK_VAULT_SEED, lock.key().as_ref()], bump = lock.vault_bump)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(init_if_needed, payer = beneficiary, associated_token::mint = mint, associated_token::authority = beneficiary,
        associated_token::token_program = token_program)]
    pub beneficiary_token_account: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[event]
pub struct LockCreated {
    pub lock: Pubkey, pub funder: Pubkey, pub beneficiary: Pubkey, pub mint: Pubkey, pub category: LockCategory, pub total: u64,
    pub start_ts: i64, pub cliff_ts: i64, pub end_ts: i64, pub tranche_count: u8,
}
#[event]
pub struct LockClaimed { pub lock: Pubkey, pub beneficiary: Pubkey, pub amount: u64, pub total_claimed: u64, pub ts: i64 }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn linear_with_cliff() {
        assert_eq!(vested_at(1000, 0, 100, 1000, &[], 99), 0);
        assert_eq!(vested_at(1000, 0, 100, 1000, &[], 100), 100);
        assert_eq!(vested_at(1000, 0, 100, 1000, &[], 500), 500);
        assert_eq!(vested_at(1000, 0, 100, 1000, &[], 5000), 1000);
    }

    #[test]
    fn plain_time_lock() {
        assert_eq!(vested_at(7, 50, 50, 50, &[], 49), 0);
        assert_eq!(vested_at(7, 50, 50, 50, &[], 50), 7);
    }

    #[test]
    fn tranches_release_in_steps() {
        let t = [(10, 3), (20, 4), (30, 3)];
        assert_eq!(vested_at(10, 0, 0, 0, &t, 9), 0);
        assert_eq!(vested_at(10, 0, 0, 0, &t, 20), 7);
        assert_eq!(vested_at(10, 0, 0, 0, &t, 31), 10);
    }
}
