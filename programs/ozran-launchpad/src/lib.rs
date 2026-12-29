//! OZRAN Launchpad sale program.
//!
//! A fixed-price token sale with escrow:
//!  * the creator deposits enough sale tokens for the hard cap when the sale is created;
//!  * contributions go into a vault owned by the sale PDA, never to the creator or to OZRAN;
//!  * if the soft cap is reached, anyone can finalize: raised funds go to the treasury fixed at
//!    creation, unsold tokens go back to the creator, and contributors claim tokens on the vesting schedule;
//!  * if the soft cap is missed, or the creator cancels before the end, every contributor can take a full refund
//!    and the creator can take the deposit back.
//!
//! There is no admin key, no fee and no instruction that moves funds anywhere else.
//! The program also holds the bonding-curve launches (curve.rs) and token locks / vesting (locker.rs).
//! A sale may name an optional guardian whose only power is pausing new contributions; the guardian can renounce the role.
//! The creator can cancel only while the soft cap has not been reached.
//! Status: NOT AUDITED. Devnet only until an independent audit is complete (see programs/README.md).

use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

pub mod curve;
pub mod curve_math;
pub mod errors;
pub mod locker;
pub mod math;
pub mod state;

pub use curve::*;
pub use locker::*;

use errors::LaunchpadError;
use state::*;

declare_id!("9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3");

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitSaleArgs {
    pub sale_id: u64,
    pub rate_num: u64,
    pub rate_den: u64,
    pub soft_cap: u64,
    pub hard_cap: u64,
    pub min_contribution: u64,
    pub max_per_wallet: u64,
    pub start_ts: i64,
    pub end_ts: i64,
    pub tge_bps: u16,
    pub cliff_seconds: i64,
    pub vesting_seconds: i64,
    /// Optional key that may pause and resume contributions only. It can never move funds,
    /// cancel the sale, or block refunds, claims or finalisation.
    pub guardian: Option<Pubkey>,
}

#[program]
pub mod ozran_launchpad {
    use super::*;

    /// Creates the sale and moves `tokens_for(hard_cap)` sale tokens from the creator into the sale's token vault.
    pub fn initialize_sale(ctx: Context<InitializeSale>, args: InitSaleArgs) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let p = math::SaleParams {
            rate_num: args.rate_num, rate_den: args.rate_den, soft_cap: args.soft_cap, hard_cap: args.hard_cap,
            min_contribution: args.min_contribution, max_per_wallet: args.max_per_wallet, start_ts: args.start_ts,
            end_ts: args.end_ts, tge_bps: args.tge_bps, cliff_seconds: args.cliff_seconds, vesting_seconds: args.vesting_seconds,
        };
        math::validate_params(&p, now)?;
        let deposit = math::tokens_for(args.hard_cap, args.rate_num, args.rate_den)?;
        require!(deposit > 0, LaunchpadError::InvalidPrice);

        let sale = &mut ctx.accounts.sale;
        sale.set_inner(Sale {
            creator: ctx.accounts.creator.key(),
            sale_id: args.sale_id,
            token_mint: ctx.accounts.token_mint.key(),
            quote_mint: ctx.accounts.quote_mint.key(),
            treasury: ctx.accounts.treasury.key(),
            rate_num: args.rate_num,
            rate_den: args.rate_den,
            soft_cap: args.soft_cap,
            hard_cap: args.hard_cap,
            min_contribution: args.min_contribution,
            max_per_wallet: args.max_per_wallet,
            start_ts: args.start_ts,
            end_ts: args.end_ts,
            tge_bps: args.tge_bps,
            cliff_seconds: args.cliff_seconds,
            vesting_seconds: args.vesting_seconds,
            tokens_deposited: deposit,
            total_raised: 0,
            contributors: 0,
            finalized: false,
            finalized_ts: 0,
            cancelled: false,
            deposit_reclaimed: false,
            bump: ctx.bumps.sale,
            token_vault_bump: ctx.bumps.token_vault,
            quote_vault_bump: ctx.bumps.quote_vault,
            guardian: args.guardian.unwrap_or_default(),
            paused: false,
            total_entitled: 0,
            total_claimed: 0,
            total_refunded: 0,
        });

        token::transfer_checked(
            CpiContext::new(ctx.accounts.token_program.to_account_info(), TransferChecked {
                from: ctx.accounts.creator_token_account.to_account_info(),
                mint: ctx.accounts.token_mint.to_account_info(),
                to: ctx.accounts.token_vault.to_account_info(),
                authority: ctx.accounts.creator.to_account_info(),
            }),
            deposit,
            ctx.accounts.token_mint.decimals,
        )?;
        emit!(SaleCreated { sale: sale.key(), creator: sale.creator, tokens_deposited: deposit, start_ts: sale.start_ts, end_ts: sale.end_ts });
        Ok(())
    }

    /// Adds `amount` quote tokens to the caller's contribution. Funds go to the sale's quote vault.
    pub fn contribute(ctx: Context<Contribute>, amount: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let sale = &mut ctx.accounts.sale;
        require!(!sale.cancelled, LaunchpadError::Cancelled);
        require!(!sale.finalized, LaunchpadError::AlreadyFinalized);
        require!(now >= sale.start_ts, LaunchpadError::NotStarted);
        require!(now < sale.end_ts, LaunchpadError::Ended);
        require!(!sale.paused, LaunchpadError::ContributionsPaused);

        let c = &mut ctx.accounts.contribution;
        if c.sale == Pubkey::default() {
            c.sale = sale.key();
            c.contributor = ctx.accounts.contributor.key();
            c.bump = ctx.bumps.contribution;
            sale.contributors = sale.contributors.checked_add(1).ok_or(LaunchpadError::MathOverflow)?;
        }
        let (raised, wallet) = math::check_contribution(amount, sale.total_raised, c.amount, sale.min_contribution, sale.max_per_wallet, sale.hard_cap)?;

        token::transfer_checked(
            CpiContext::new(ctx.accounts.token_program.to_account_info(), TransferChecked {
                from: ctx.accounts.contributor_quote_account.to_account_info(),
                mint: ctx.accounts.quote_mint.to_account_info(),
                to: ctx.accounts.quote_vault.to_account_info(),
                authority: ctx.accounts.contributor.to_account_info(),
            }),
            amount,
            ctx.accounts.quote_mint.decimals,
        )?;
        // Track what the token vault will owe: the change in this wallet's rounded-down entitlement.
        let before = math::tokens_for(c.amount, sale.rate_num, sale.rate_den)?;
        let after = math::tokens_for(wallet, sale.rate_num, sale.rate_den)?;
        sale.total_entitled = sale.total_entitled
            .checked_add(after.checked_sub(before).ok_or(LaunchpadError::MathOverflow)?)
            .ok_or(LaunchpadError::MathOverflow)?;
        sale.total_raised = raised;
        c.amount = wallet;
        emit!(Contributed { sale: sale.key(), contributor: c.contributor, amount, total_raised: raised });
        Ok(())
    }

    /// Closes a successful sale. Anyone may call it once the sale has ended (or sold out) above the soft cap.
    pub fn finalize(ctx: Context<Finalize>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let sale = &ctx.accounts.sale;
        require!(!sale.cancelled, LaunchpadError::Cancelled);
        require!(!sale.finalized, LaunchpadError::AlreadyFinalized);
        require!(now >= sale.end_ts || sale.total_raised == sale.hard_cap, LaunchpadError::StillRunning);
        require!(sale.total_raised >= sale.soft_cap, LaunchpadError::SoftCapNotReached);

        let sold = math::tokens_for(sale.total_raised, sale.rate_num, sale.rate_den)?;
        let unsold = sale.tokens_deposited.checked_sub(sold).ok_or(LaunchpadError::MathOverflow)?;
        let (creator, id, bump, raised) = (sale.creator, sale.sale_id.to_le_bytes(), sale.bump, sale.total_raised);
        let seeds: &[&[u8]] = &[SALE_SEED, creator.as_ref(), &id, &[bump]];
        let signer = &[seeds];

        if raised > 0 {
            token::transfer_checked(
                CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
                    from: ctx.accounts.quote_vault.to_account_info(),
                    mint: ctx.accounts.quote_mint.to_account_info(),
                    to: ctx.accounts.treasury_token_account.to_account_info(),
                    authority: ctx.accounts.sale.to_account_info(),
                }, signer),
                raised,
                ctx.accounts.quote_mint.decimals,
            )?;
        }
        if unsold > 0 {
            token::transfer_checked(
                CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
                    from: ctx.accounts.token_vault.to_account_info(),
                    mint: ctx.accounts.token_mint.to_account_info(),
                    to: ctx.accounts.creator_token_account.to_account_info(),
                    authority: ctx.accounts.sale.to_account_info(),
                }, signer),
                unsold,
                ctx.accounts.token_mint.decimals,
            )?;
        }
        let sale = &mut ctx.accounts.sale;
        sale.finalized = true;
        sale.finalized_ts = now;
        emit!(Finalized { sale: sale.key(), total_raised: raised, tokens_sold: sold, unsold_returned: unsold });
        Ok(())
    }

    /// Sends the caller the part of their tokens that has vested and not yet been claimed.
    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let sale = &ctx.accounts.sale;
        require!(sale.finalized, LaunchpadError::NotFinalized);
        let c = &ctx.accounts.contribution;
        let entitlement = math::tokens_for(c.amount, sale.rate_num, sale.rate_den)?;
        let unlocked = math::vested(entitlement, sale.tge_bps, sale.finalized_ts, sale.cliff_seconds, sale.vesting_seconds, now);
        let amount = unlocked.checked_sub(c.claimed).ok_or(LaunchpadError::MathOverflow)?;
        require!(amount > 0, LaunchpadError::NothingToClaim);

        let (creator, id, bump) = (sale.creator, sale.sale_id.to_le_bytes(), sale.bump);
        let seeds: &[&[u8]] = &[SALE_SEED, creator.as_ref(), &id, &[bump]];
        token::transfer_checked(
            CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
                from: ctx.accounts.token_vault.to_account_info(),
                mint: ctx.accounts.token_mint.to_account_info(),
                to: ctx.accounts.contributor_token_account.to_account_info(),
                authority: ctx.accounts.sale.to_account_info(),
            }, &[seeds]),
            amount,
            ctx.accounts.token_mint.decimals,
        )?;
        let sale = &mut ctx.accounts.sale;
        sale.total_claimed = sale.total_claimed.checked_add(amount).ok_or(LaunchpadError::MathOverflow)?;
        let c = &mut ctx.accounts.contribution;
        c.claimed = unlocked;
        emit!(Claimed { sale: c.sale, contributor: c.contributor, amount, total_claimed: unlocked });
        Ok(())
    }

    /// Returns the caller's full contribution after a failed or cancelled sale.
    pub fn refund(ctx: Context<Refund>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let sale = &ctx.accounts.sale;
        require!(sale.failed(now), LaunchpadError::RefundUnavailable);
        let c = &ctx.accounts.contribution;
        require!(!c.refunded, LaunchpadError::AlreadyRefunded);
        let amount = c.amount;
        require!(amount > 0, LaunchpadError::NothingToClaim);

        let (creator, id, bump) = (sale.creator, sale.sale_id.to_le_bytes(), sale.bump);
        let seeds: &[&[u8]] = &[SALE_SEED, creator.as_ref(), &id, &[bump]];
        token::transfer_checked(
            CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
                from: ctx.accounts.quote_vault.to_account_info(),
                mint: ctx.accounts.quote_mint.to_account_info(),
                to: ctx.accounts.contributor_quote_account.to_account_info(),
                authority: ctx.accounts.sale.to_account_info(),
            }, &[seeds]),
            amount,
            ctx.accounts.quote_mint.decimals,
        )?;
        let sale = &mut ctx.accounts.sale;
        sale.total_refunded = sale.total_refunded.checked_add(amount).ok_or(LaunchpadError::MathOverflow)?;
        let c = &mut ctx.accounts.contribution;
        c.refunded = true;
        emit!(Refunded { sale: c.sale, contributor: c.contributor, amount });
        Ok(())
    }

    /// Lets the creator cancel before the sale ends, but only while the soft cap has not been reached:
    /// once it has, the sale belongs to its contributors and runs to finalisation. Every contributor can then take a full refund.
    pub fn cancel(ctx: Context<Cancel>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let sale = &mut ctx.accounts.sale;
        require!(!sale.finalized && !sale.cancelled && now < sale.end_ts, LaunchpadError::CannotCancel);
        // Nothing raised yet (e.g. a soft cap of 0 before the first contribution) can always be cancelled.
        require!(sale.total_raised == 0 || sale.total_raised < sale.soft_cap, LaunchpadError::CancelAfterSoftCap);
        sale.cancelled = true;
        emit!(Cancelled { sale: sale.key(), total_raised: sale.total_raised });
        Ok(())
    }

    /// Returns the creator's token deposit after a failed or cancelled sale.
    pub fn reclaim_deposit(ctx: Context<ReclaimDeposit>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let sale = &ctx.accounts.sale;
        require!(sale.failed(now) && !sale.deposit_reclaimed, LaunchpadError::ReclaimUnavailable);
        let amount = ctx.accounts.token_vault.amount;
        let (creator, id, bump) = (sale.creator, sale.sale_id.to_le_bytes(), sale.bump);
        let seeds: &[&[u8]] = &[SALE_SEED, creator.as_ref(), &id, &[bump]];
        if amount > 0 {
            token::transfer_checked(
                CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
                    from: ctx.accounts.token_vault.to_account_info(),
                    mint: ctx.accounts.token_mint.to_account_info(),
                    to: ctx.accounts.creator_token_account.to_account_info(),
                    authority: ctx.accounts.sale.to_account_info(),
                }, &[seeds]),
                amount,
                ctx.accounts.token_mint.decimals,
            )?;
        }
        let sale = &mut ctx.accounts.sale;
        sale.deposit_reclaimed = true;
        emit!(DepositReclaimed { sale: sale.key(), creator: sale.creator, amount });
        Ok(())
    }

    /// Guardian only: pause or resume new contributions. Refunds, claims, finalisation and cancellation are unaffected,
    /// and the guardian cannot move any funds.
    pub fn set_paused(ctx: Context<SetPaused>, paused: bool) -> Result<()> {
        let sale = &mut ctx.accounts.sale;
        require!(sale.has_guardian() && sale.guardian == ctx.accounts.guardian.key(), LaunchpadError::NotGuardian);
        if paused {
            require!(!sale.finalized, LaunchpadError::AlreadyFinalized);
            require!(!sale.cancelled, LaunchpadError::Cancelled);
        }
        sale.paused = paused;
        emit!(PauseChanged { sale: sale.key(), paused });
        Ok(())
    }

    /// Guardian only: give up the guardian role for good. Afterwards nobody can pause the sale. Refused while the sale
    /// is paused, so renouncing can never leave contributions stuck in the paused state.
    pub fn renounce_guardian(ctx: Context<SetPaused>) -> Result<()> {
        let sale = &mut ctx.accounts.sale;
        require!(sale.has_guardian() && sale.guardian == ctx.accounts.guardian.key(), LaunchpadError::NotGuardian);
        require!(!sale.paused, LaunchpadError::RenounceWhilePaused);
        let old = sale.guardian;
        sale.guardian = Pubkey::default();
        emit!(GuardianRenounced { sale: sale.key(), guardian: old });
        Ok(())
    }

    /// Anyone may call. Moves only surplus, never anything owed:
    ///  * sale tokens above what contributors are still owed go to the creator's associated account;
    ///  * quote tokens above unrefunded contributions go to the sale's fixed treasury.
    /// Surplus is rounding dust or tokens sent to a vault by mistake. Available once the sale is finalized or has failed.
    pub fn sweep(ctx: Context<Sweep>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let sale = &ctx.accounts.sale;
        let token_owed = sale.tokens_owed(ctx.accounts.token_vault.amount, now).ok_or(LaunchpadError::SweepUnavailable)?;
        let quote_owed = sale.quote_owed(now).ok_or(LaunchpadError::SweepUnavailable)?;
        let tokens = ctx.accounts.token_vault.amount.saturating_sub(token_owed);
        let quote = ctx.accounts.quote_vault.amount.saturating_sub(quote_owed);
        require!(tokens > 0 || quote > 0, LaunchpadError::NothingToSweep);

        let (creator, id, bump) = (sale.creator, sale.sale_id.to_le_bytes(), sale.bump);
        let seeds: &[&[u8]] = &[SALE_SEED, creator.as_ref(), &id, &[bump]];
        if tokens > 0 {
            token::transfer_checked(
                CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
                    from: ctx.accounts.token_vault.to_account_info(),
                    mint: ctx.accounts.token_mint.to_account_info(),
                    to: ctx.accounts.creator_token_account.to_account_info(),
                    authority: ctx.accounts.sale.to_account_info(),
                }, &[seeds]),
                tokens,
                ctx.accounts.token_mint.decimals,
            )?;
        }
        if quote > 0 {
            token::transfer_checked(
                CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
                    from: ctx.accounts.quote_vault.to_account_info(),
                    mint: ctx.accounts.quote_mint.to_account_info(),
                    to: ctx.accounts.treasury_token_account.to_account_info(),
                    authority: ctx.accounts.sale.to_account_info(),
                }, &[seeds]),
                quote,
                ctx.accounts.quote_mint.decimals,
            )?;
        }
        emit!(Swept { sale: ctx.accounts.sale.key(), tokens_to_creator: tokens, quote_to_treasury: quote });
        Ok(())
    }

    /// Closes the caller's contribution record and returns its rent, once nothing is left to collect:
    /// after a refund, or after the full entitlement has been claimed.
    pub fn close_contribution(ctx: Context<CloseContribution>) -> Result<()> {
        let sale = &ctx.accounts.sale;
        let c = &ctx.accounts.contribution;
        let done = c.refunded
            || (sale.finalized && c.claimed >= math::tokens_for(c.amount, sale.rate_num, sale.rate_den)?);
        require!(done, LaunchpadError::ContributionOpen);
        emit!(ContributionClosed { sale: c.sale, contributor: c.contributor });
        Ok(())
    }

    // ------------------------------------------------------------ bonding curve (see curve.rs)

    /// Creates a bonding-curve launch for a mint with no mint or freeze authority and deposits its tokens.
    pub fn create_curve(ctx: Context<CreateCurve>, args: CreateCurveArgs) -> Result<()> {
        curve::create_curve_handler(ctx, args)
    }

    /// Buys with at most `max_sol` lamports (fees included), receiving at least `min_tokens_out`.
    pub fn curve_buy(ctx: Context<Trade>, max_sol: u64, min_tokens_out: u64) -> Result<()> {
        curve::buy_handler(ctx, max_sol, min_tokens_out)
    }

    /// Sells `tokens_in`, receiving at least `min_sol_out` lamports after fees.
    pub fn curve_sell(ctx: Context<Trade>, tokens_in: u64, min_sol_out: u64) -> Result<()> {
        curve::sell_handler(ctx, tokens_in, min_sol_out)
    }

    /// Moves a graduated curve's liquidity into a new Raydium CPMM pool. Anyone may call it.
    pub fn migrate(ctx: Context<Migrate>) -> Result<()> {
        curve::migrate_handler(ctx)
    }

    /// After the LP lock ends, the creator takes the LP tokens (lock mode only).
    pub fn withdraw_lp(ctx: Context<WithdrawLp>) -> Result<()> {
        curve::withdraw_lp_handler(ctx)
    }

    // ------------------------------------------------------------ locks and vesting (see locker.rs)

    /// Locks tokens for a beneficiary on a fixed, unchangeable schedule.
    pub fn create_lock(ctx: Context<CreateLock>, args: CreateLockArgs) -> Result<()> {
        locker::create_lock_handler(ctx, args)
    }

    /// Sends the beneficiary everything vested and not yet claimed.
    pub fn claim_lock(ctx: Context<ClaimLock>) -> Result<()> {
        locker::claim_lock_handler(ctx)
    }
}

// ---------------------------------------------------------------- accounts

#[derive(Accounts)]
#[instruction(args: InitSaleArgs)]
pub struct InitializeSale<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(init, payer = creator, space = 8 + Sale::INIT_SPACE, seeds = [SALE_SEED, creator.key().as_ref(), &args.sale_id.to_le_bytes()], bump)]
    pub sale: Account<'info, Sale>,
    #[account(constraint = token_mint.freeze_authority.is_none() @ LaunchpadError::FreezableSaleToken)]
    pub token_mint: Account<'info, Mint>,
    #[account(constraint = quote_mint.key() != token_mint.key() @ LaunchpadError::InvalidPrice)]
    pub quote_mint: Account<'info, Mint>,
    #[account(init, payer = creator, token::mint = token_mint, token::authority = sale, seeds = [TOKEN_VAULT_SEED, sale.key().as_ref()], bump)]
    pub token_vault: Account<'info, TokenAccount>,
    #[account(init, payer = creator, token::mint = quote_mint, token::authority = sale, seeds = [QUOTE_VAULT_SEED, sale.key().as_ref()], bump)]
    pub quote_vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = token_mint, token::authority = creator)]
    pub creator_token_account: Account<'info, TokenAccount>,
    /// CHECK: any wallet or PDA (e.g. a Squads vault). Raised funds go to its associated token account. Fixed here, never changeable.
    pub treasury: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Contribute<'info> {
    #[account(mut)]
    pub contributor: Signer<'info>,
    #[account(mut, has_one = quote_mint)]
    pub sale: Account<'info, Sale>,
    #[account(init_if_needed, payer = contributor, space = 8 + Contribution::INIT_SPACE, seeds = [CONTRIBUTION_SEED, sale.key().as_ref(), contributor.key().as_ref()], bump)]
    pub contribution: Account<'info, Contribution>,
    pub quote_mint: Account<'info, Mint>,
    #[account(mut, token::mint = quote_mint, token::authority = contributor)]
    pub contributor_quote_account: Account<'info, TokenAccount>,
    #[account(mut, seeds = [QUOTE_VAULT_SEED, sale.key().as_ref()], bump = sale.quote_vault_bump)]
    pub quote_vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Finalize<'info> {
    /// Anyone can finalize; the caller pays rent if a destination token account has to be created.
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, has_one = token_mint, has_one = quote_mint, has_one = treasury)]
    pub sale: Account<'info, Sale>,
    pub token_mint: Account<'info, Mint>,
    pub quote_mint: Account<'info, Mint>,
    #[account(mut, seeds = [TOKEN_VAULT_SEED, sale.key().as_ref()], bump = sale.token_vault_bump)]
    pub token_vault: Account<'info, TokenAccount>,
    #[account(mut, seeds = [QUOTE_VAULT_SEED, sale.key().as_ref()], bump = sale.quote_vault_bump)]
    pub quote_vault: Account<'info, TokenAccount>,
    /// CHECK: checked against sale.treasury by has_one.
    pub treasury: UncheckedAccount<'info>,
    #[account(init_if_needed, payer = payer, associated_token::mint = quote_mint, associated_token::authority = treasury)]
    pub treasury_token_account: Account<'info, TokenAccount>,
    /// CHECK: checked against sale.creator.
    #[account(address = sale.creator)]
    pub creator: UncheckedAccount<'info>,
    /// Receives unsold tokens: the creator's associated account, created if needed.
    #[account(init_if_needed, payer = payer, associated_token::mint = token_mint, associated_token::authority = creator)]
    pub creator_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub contributor: Signer<'info>,
    #[account(mut, has_one = token_mint)]
    pub sale: Account<'info, Sale>,
    #[account(mut, seeds = [CONTRIBUTION_SEED, sale.key().as_ref(), contributor.key().as_ref()], bump = contribution.bump, has_one = sale, has_one = contributor)]
    pub contribution: Account<'info, Contribution>,
    pub token_mint: Account<'info, Mint>,
    #[account(mut, seeds = [TOKEN_VAULT_SEED, sale.key().as_ref()], bump = sale.token_vault_bump)]
    pub token_vault: Account<'info, TokenAccount>,
    #[account(init_if_needed, payer = contributor, associated_token::mint = token_mint, associated_token::authority = contributor)]
    pub contributor_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Refund<'info> {
    pub contributor: Signer<'info>,
    #[account(mut, has_one = quote_mint)]
    pub sale: Account<'info, Sale>,
    #[account(mut, seeds = [CONTRIBUTION_SEED, sale.key().as_ref(), contributor.key().as_ref()], bump = contribution.bump, has_one = sale, has_one = contributor)]
    pub contribution: Account<'info, Contribution>,
    pub quote_mint: Account<'info, Mint>,
    #[account(mut, seeds = [QUOTE_VAULT_SEED, sale.key().as_ref()], bump = sale.quote_vault_bump)]
    pub quote_vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = quote_mint, token::authority = contributor)]
    pub contributor_quote_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Cancel<'info> {
    pub creator: Signer<'info>,
    #[account(mut, has_one = creator @ LaunchpadError::Unauthorized)]
    pub sale: Account<'info, Sale>,
}

#[derive(Accounts)]
pub struct ReclaimDeposit<'info> {
    pub creator: Signer<'info>,
    #[account(mut, has_one = creator @ LaunchpadError::Unauthorized, has_one = token_mint)]
    pub sale: Account<'info, Sale>,
    pub token_mint: Account<'info, Mint>,
    #[account(mut, seeds = [TOKEN_VAULT_SEED, sale.key().as_ref()], bump = sale.token_vault_bump)]
    pub token_vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = token_mint, token::authority = creator)]
    pub creator_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct SetPaused<'info> {
    pub guardian: Signer<'info>,
    #[account(mut)]
    pub sale: Account<'info, Sale>,
}

#[derive(Accounts)]
pub struct Sweep<'info> {
    /// Anyone can sweep; the caller pays rent if a destination token account has to be created.
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(has_one = token_mint, has_one = quote_mint, has_one = treasury)]
    pub sale: Account<'info, Sale>,
    pub token_mint: Account<'info, Mint>,
    pub quote_mint: Account<'info, Mint>,
    #[account(mut, seeds = [TOKEN_VAULT_SEED, sale.key().as_ref()], bump = sale.token_vault_bump)]
    pub token_vault: Account<'info, TokenAccount>,
    #[account(mut, seeds = [QUOTE_VAULT_SEED, sale.key().as_ref()], bump = sale.quote_vault_bump)]
    pub quote_vault: Account<'info, TokenAccount>,
    /// CHECK: checked against sale.treasury by has_one.
    pub treasury: UncheckedAccount<'info>,
    #[account(init_if_needed, payer = payer, associated_token::mint = quote_mint, associated_token::authority = treasury)]
    pub treasury_token_account: Account<'info, TokenAccount>,
    /// CHECK: checked against sale.creator.
    #[account(address = sale.creator)]
    pub creator: UncheckedAccount<'info>,
    #[account(init_if_needed, payer = payer, associated_token::mint = token_mint, associated_token::authority = creator)]
    pub creator_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CloseContribution<'info> {
    #[account(mut)]
    pub contributor: Signer<'info>,
    pub sale: Account<'info, Sale>,
    #[account(mut, close = contributor, seeds = [CONTRIBUTION_SEED, sale.key().as_ref(), contributor.key().as_ref()], bump = contribution.bump, has_one = sale, has_one = contributor)]
    pub contribution: Account<'info, Contribution>,
}

// ---------------------------------------------------------------- events (for indexers and the app's verifier)

#[event]
pub struct SaleCreated { pub sale: Pubkey, pub creator: Pubkey, pub tokens_deposited: u64, pub start_ts: i64, pub end_ts: i64 }
#[event]
pub struct Contributed { pub sale: Pubkey, pub contributor: Pubkey, pub amount: u64, pub total_raised: u64 }
#[event]
pub struct Finalized { pub sale: Pubkey, pub total_raised: u64, pub tokens_sold: u64, pub unsold_returned: u64 }
#[event]
pub struct Claimed { pub sale: Pubkey, pub contributor: Pubkey, pub amount: u64, pub total_claimed: u64 }
#[event]
pub struct Refunded { pub sale: Pubkey, pub contributor: Pubkey, pub amount: u64 }
#[event]
pub struct Cancelled { pub sale: Pubkey, pub total_raised: u64 }
#[event]
pub struct DepositReclaimed { pub sale: Pubkey, pub creator: Pubkey, pub amount: u64 }
#[event]
pub struct PauseChanged { pub sale: Pubkey, pub paused: bool }
#[event]
pub struct GuardianRenounced { pub sale: Pubkey, pub guardian: Pubkey }
#[event]
pub struct Swept { pub sale: Pubkey, pub tokens_to_creator: u64, pub quote_to_treasury: u64 }
#[event]
pub struct ContributionClosed { pub sale: Pubkey, pub contributor: Pubkey }
