//! OZRAN trading vault (Phase 5b).
//!
//! One vault per user. The owner deposits by plain token transfer, and can withdraw any token at any time, also
//! while paused, after the executor is revoked, and while the admin has paused everything. The owner may
//! authorise one executor key, which (from stage S2 on) may only swap inside the vault, within limits the owner
//! signed, with the result checked on-chain.
//!
//! The admin of a config has stop-only powers (pause every vault of the config, revoke an executor key). No
//! instruction lets the admin or the executor move funds out of a vault.
//!
//! Stage C adds: an OZRAN fee on automated trades (admin-set, at most 1 % on-chain, paid only up to the ceiling the
//! owner accepted), take-profit / stop-loss self-exits above an owner-set floor, and an owner instruction to close a
//! position record.
//!
//! Status: stage S3 + C. NOT AUDITED. Devnet only until an independent audit.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{instruction::{AccountMeta, Instruction}, program::invoke_signed};
use anchor_spl::token::{Mint as SplMint, Token, TokenAccount as SplTokenAccount};
use anchor_spl::token_interface::{self, CloseAccount, Mint, TokenAccount, TokenInterface, TransferChecked};

pub mod errors;
pub mod guard;
pub mod math;
pub mod state;

use errors::VaultError;
use state::*;

declare_id!("5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg");

/// Programs a vault must never be allowed to call as a "swap": with the vault as signer, a direct call to any of
/// them could move vault funds or change account authorities.
fn forbidden_swap_program(key: &Pubkey) -> bool {
    *key == anchor_spl::token::ID
        || *key == anchor_spl::token_2022::ID
        || *key == anchor_spl::associated_token::ID
        || *key == anchor_lang::system_program::ID
        || *key == crate::ID
}


#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct BuyArgs {
    /// Hash of the leader transaction's signature (computed off-chain). Keys the replay receipt.
    pub signal: [u8; 32],
    /// Block time of the leader transaction.
    pub signal_ts: i64,
    /// Most WSOL (lamports) the swap may take from the vault.
    pub amount_in: u64,
    /// Fewest tokens the swap must deliver to the vault.
    pub min_out: u64,
    /// Instruction data for the swap program (its accounts are the remaining accounts, in order).
    pub route_data: Vec<u8>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct SellArgs {
    pub signal: [u8; 32],
    pub signal_ts: i64,
    /// Share of the automated position to sell (the leader's sold share), 1..=10000.
    pub share_bps: u16,
    /// Fewest lamports (WSOL) the sale must return to the vault.
    pub min_out: u64,
    pub route_data: Vec<u8>,
}

/// Checks shared by every executor action, before any CPI.
fn check_executor(config: &Config, vault: &Vault, executor: &Pubkey, signal_ts: i64, now: i64) -> Result<()> {
    require!(vault.executor != Pubkey::default() && vault.executor == *executor, VaultError::NotExecutor);
    require!(!config.is_revoked(executor), VaultError::NotExecutor);
    require!(!vault.paused && !config.paused_all, VaultError::ExecutionPaused);
    require!(now < vault.policy.expires_at, VaultError::Expired);
    require!(math::is_fresh(signal_ts, now), VaultError::StaleSignal);
    Ok(())
}

/// Calls the swap program with the vault PDA as signer, passing the remaining accounts in order.
fn swap_cpi<'info>(swap_program: &AccountInfo<'info>, vault: &AccountInfo<'info>, route: &[AccountInfo<'info>], data: Vec<u8>, seeds: &[&[u8]]) -> Result<()> {
    let metas = route.iter().map(|a| AccountMeta {
        pubkey: *a.key,
        is_signer: a.is_signer || a.key == vault.key,
        is_writable: a.is_writable,
    }).collect();
    let ix = Instruction { program_id: *swap_program.key, accounts: metas, data };
    let mut infos: Vec<AccountInfo<'info>> = route.to_vec();
    infos.push(vault.clone());
    infos.push(swap_program.clone());
    invoke_signed(&ix, &infos, &[seeds])?;
    Ok(())
}

fn check_mint_rules(mint: &SplMint, rules: u8) -> Result<()> {
    if rules & RULE_NO_FREEZE_AUTHORITY != 0 {
        require!(mint.freeze_authority.is_none(), VaultError::MintNotAllowed);
    }
    if rules & RULE_NO_MINT_AUTHORITY != 0 {
        require!(mint.mint_authority.is_none(), VaultError::MintNotAllowed);
    }
    Ok(())
}

/// The fee rate a vault pays: the config's fee, refused when it is above what the owner accepted.
fn fee_rate(fee: &FeeConfig, terms: &Terms, vault: &Pubkey) -> Result<u16> {
    require!(fee.treasury != *vault, VaultError::InvalidFee);
    require!(fee.fee_bps <= MAX_FEE_BPS, VaultError::InvalidFee);
    require!(fee.fee_bps <= terms.max_fee_bps, VaultError::FeeNotAccepted);
    Ok(fee.fee_bps)
}

/// Moves the fee (WSOL) from the vault to the treasury's WSOL account, signed by the vault PDA.
fn pay_fee<'info>(token_program: &AccountInfo<'info>, mint: &AccountInfo<'info>, from: &AccountInfo<'info>, to: &AccountInfo<'info>,
    vault: &AccountInfo<'info>, amount: u64, seeds: &[&[u8]]) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token_interface::transfer_checked(
        CpiContext::new_with_signer(token_program.clone(), TransferChecked { from: from.clone(), mint: mint.clone(), to: to.clone(), authority: vault.clone() }, &[seeds]),
        amount,
        9,
    )
}

/// Shared by `execute_sell` (leader signal) and `execute_exit` (take-profit / stop-loss, no leader signal).
fn sell<'info>(ctx: Context<'_, '_, 'info, 'info, ExecuteSell<'info>>, args: SellArgs, exit: bool) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let a = &ctx.accounts;
    check_executor(&a.config, &a.vault, &a.executor.key(), args.signal_ts, now)?;
    require!(a.config.is_swap_program(&a.swap_program.key()), VaultError::NotSwapProgram);
    let fee_bps = fee_rate(&a.fee_config, &a.terms, &a.vault.key())?;
    if exit {
        require!(a.terms.exit_floor_bps > 0, VaultError::ExitsOff);
    }
    let (day_start, reset) = math::roll_day(a.vault.day_start, now);
    let sells_today = if reset { 0 } else { a.vault.sells_today };
    require!(a.vault.policy.allow_sells && sells_today < a.vault.policy.daily_sell_count, VaultError::SellsOff);
    require!(args.min_out > 0, VaultError::ZeroAmount);
    let (amount_in, reduce) = math::sell_amount(a.position.amount, args.share_bps, a.vault_token.amount)?;
    let cost_of_sold = math::pro_rata(a.position.cost, amount_in.min(a.position.amount), a.position.amount)?;
    let mut floor = math::floor_out(cost_of_sold, a.vault.policy.sell_floor_bps);
    if exit {
        floor = floor.max(math::exit_floor(cost_of_sold, a.terms.exit_floor_bps));
    }

    let vault_key = a.vault.key();
    let (wsol_key, token_key, wsol_mint, token_mint) = (a.vault_wsol.key(), a.vault_token.key(), a.wsol_mint.key(), a.token_mint.key());
    guard::fence(ctx.remaining_accounts, &vault_key, [&wsol_key, &token_key])?;
    let (wsol_before, token_before) = (a.vault_wsol.amount, a.vault_token.amount);

    let (config, owner, bump) = (a.vault.config, a.vault.owner, a.vault.bump);
    let seeds: &[&[u8]] = &[VAULT_SEED, config.as_ref(), owner.as_ref(), &[bump]];
    swap_cpi(&a.swap_program.to_account_info(), &a.vault.to_account_info(), ctx.remaining_accounts, args.route_data, seeds)?;

    let wsol_after = guard::after(&ctx.accounts.vault_wsol.to_account_info(), &vault_key, &wsol_mint)?;
    let token_after = guard::after(&ctx.accounts.vault_token.to_account_info(), &vault_key, &token_mint)?;
    let sold = token_before.checked_sub(token_after).ok_or(VaultError::AccountTampered)?;
    require!(sold <= amount_in, VaultError::OverSpent);
    let received = wsol_after.checked_sub(wsol_before).ok_or(VaultError::AccountTampered)?;
    let fee = math::fee_of(received, fee_bps);
    let net = received - fee;
    require!(net >= args.min_out, VaultError::MinOutNotMet);
    require!(net >= floor, VaultError::FloorNotMet);
    let a = &ctx.accounts;
    pay_fee(&a.token_program.to_account_info(), &a.wsol_mint.to_account_info(), &a.vault_wsol.to_account_info(),
        &a.treasury_wsol.to_account_info(), &a.vault.to_account_info(), fee, seeds)?;

    ctx.accounts.receipt.set_inner(Receipt { vault: vault_key, payer: ctx.accounts.executor.key(), created_ts: now, bump: ctx.bumps.receipt });
    let p = &mut ctx.accounts.position;
    let cost_reduce = math::pro_rata(p.cost, reduce, p.amount)?;
    p.amount = p.amount.checked_sub(reduce).ok_or(VaultError::MathOverflow)?;
    p.cost = p.cost.checked_sub(cost_reduce).ok_or(VaultError::MathOverflow)?;
    let closed = p.amount == 0;
    let v = &mut ctx.accounts.vault;
    v.day_start = day_start;
    if reset {
        v.bought_today = 0;
    }
    v.sells_today = sells_today.checked_add(1).ok_or(VaultError::MathOverflow)?;
    v.executions = v.executions.checked_add(1).ok_or(VaultError::MathOverflow)?;
    if closed {
        v.open_positions = v.open_positions.saturating_sub(1);
        ctx.accounts.position.close(ctx.accounts.position_payer.to_account_info())?;
    }
    emit!(Sold { vault: vault_key, mint: token_mint, signal: args.signal, sold, received: net, fee, closed, exit });
    Ok(())
}

#[program]
pub mod ozran_trading_vault {
    use super::*;

    /// Creates a config whose admin is the signer. `swap_programs` are fixed for the config's lifetime.
    pub fn init_config(ctx: Context<InitConfig>, swap_programs: [Pubkey; 2], wsol_mint: Pubkey) -> Result<()> {
        require!(swap_programs[0] != Pubkey::default(), VaultError::InvalidSwapPrograms);
        for p in swap_programs.iter().filter(|p| **p != Pubkey::default()) {
            require!(!forbidden_swap_program(p), VaultError::InvalidSwapPrograms);
        }
        require!(wsol_mint != Pubkey::default(), VaultError::InvalidSwapPrograms);
        ctx.accounts.config.set_inner(Config {
            admin: ctx.accounts.admin.key(),
            paused_all: false,
            revoked: [Pubkey::default(); MAX_REVOKED],
            swap_programs,
            wsol_mint,
            bump: ctx.bumps.config,
        });
        Ok(())
    }

    /// Admin: stop (or restart) execution for every vault of this config. Never blocks withdraw.
    pub fn admin_set_paused_all(ctx: Context<AdminOnly>, paused: bool) -> Result<()> {
        ctx.accounts.config.paused_all = paused;
        emit!(PausedAll { config: ctx.accounts.config.key(), paused });
        Ok(())
    }

    /// Admin: refuse an executor key in every vault of this config (leak response). Permanent.
    pub fn admin_revoke(ctx: Context<AdminOnly>, key: Pubkey) -> Result<()> {
        require!(key != Pubkey::default(), VaultError::InvalidExecutor);
        let c = &mut ctx.accounts.config;
        if c.is_revoked(&key) {
            return Ok(());
        }
        let slot = c.revoked.iter_mut().find(|k| **k == Pubkey::default()).ok_or(VaultError::RevokedListFull)?;
        *slot = key;
        emit!(ExecutorRevoked { config: c.key(), executor: key });
        Ok(())
    }

    /// Creates an empty vault with automation off. The vault stays bound to this config.
    pub fn create_vault(ctx: Context<CreateVault>) -> Result<()> {
        ctx.accounts.vault.set_inner(Vault {
            owner: ctx.accounts.owner.key(),
            config: ctx.accounts.config.key(),
            executor: Pubkey::default(),
            paused: false,
            policy: Policy::default(),
            day_start: 0,
            bought_today: 0,
            sells_today: 0,
            executions: 0,
            open_positions: 0,
            bump: ctx.bumps.vault,
        });
        emit!(VaultCreated { vault: ctx.accounts.vault.key(), owner: ctx.accounts.owner.key() });
        Ok(())
    }

    /// Owner: replace the limits.
    pub fn set_policy(ctx: Context<OwnerOnly>, policy: Policy) -> Result<()> {
        math::validate_policy(&policy, Clock::get()?.unix_timestamp)?;
        ctx.accounts.vault.policy = policy;
        emit!(PolicySet { vault: ctx.accounts.vault.key(), policy });
        Ok(())
    }

    /// Owner: authorise an executor key. `Pubkey::default()` turns automation off at once.
    pub fn set_executor(ctx: Context<OwnerOnly>, executor: Pubkey) -> Result<()> {
        let v = &ctx.accounts.vault;
        if executor != Pubkey::default() {
            require!(executor != v.key() && executor != v.owner, VaultError::InvalidExecutor);
            require!(!ctx.accounts.config.is_revoked(&executor), VaultError::InvalidExecutor);
        }
        ctx.accounts.vault.executor = executor;
        emit!(ExecutorSet { vault: ctx.accounts.vault.key(), executor });
        Ok(())
    }

    /// Owner: pause or resume execution for this vault. Never blocks withdraw.
    pub fn set_paused(ctx: Context<OwnerOnly>, paused: bool) -> Result<()> {
        ctx.accounts.vault.paused = paused;
        emit!(Paused { vault: ctx.accounts.vault.key(), paused });
        Ok(())
    }

    /// Owner: move `amount` of a token from the vault to the owner's own associated token account.
    /// Deliberately checks nothing about pause, expiry, executor or admin state: withdrawing is never blocked.
    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        require!(amount > 0, VaultError::ZeroAmount);
        let v = &ctx.accounts.vault;
        let (config, owner, bump) = (v.config, v.owner, v.bump);
        let seeds: &[&[u8]] = &[VAULT_SEED, config.as_ref(), owner.as_ref(), &[bump]];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
                from: ctx.accounts.vault_token.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.owner_token.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            }, &[seeds]),
            amount,
            ctx.accounts.mint.decimals,
        )?;
        emit!(Withdrawn { vault: ctx.accounts.vault.key(), mint: ctx.accounts.mint.key(), amount });
        Ok(())
    }

    /// Owner: close an empty vault token account and return its rent to the owner.
    pub fn close_token_account(ctx: Context<CloseTokenAccount>) -> Result<()> {
        require!(ctx.accounts.vault_token.amount == 0, VaultError::NotEmpty);
        let v = &ctx.accounts.vault;
        let (config, owner, bump) = (v.config, v.owner, v.bump);
        let seeds: &[&[u8]] = &[VAULT_SEED, config.as_ref(), owner.as_ref(), &[bump]];
        token_interface::close_account(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), CloseAccount {
            account: ctx.accounts.vault_token.to_account_info(),
            destination: ctx.accounts.owner.to_account_info(),
            authority: ctx.accounts.vault.to_account_info(),
        }, &[seeds]))
    }

    /// Executor: buy a token with the vault's WSOL through an allowed swap program, within the owner's limits.
    /// Before the call: executor, pause, expiry, freshness, replay receipt, caps, mint rules, account fence.
    /// After it: the vault spent at most `amount_in`, received at least `min_out`, and both token accounts are
    /// still the vault's with no delegate or close authority.
    pub fn execute_buy<'info>(ctx: Context<'_, '_, 'info, 'info, ExecuteBuy<'info>>, args: BuyArgs) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let a = &ctx.accounts;
        check_executor(&a.config, &a.vault, &a.executor.key(), args.signal_ts, now)?;
        require!(a.config.is_swap_program(&a.swap_program.key()), VaultError::NotSwapProgram);
        let fee_bps = fee_rate(&a.fee_config, &a.terms, &a.vault.key())?;
        require!(a.token_mint.key() != a.config.wsol_mint, VaultError::MintNotAllowed);
        check_mint_rules(&a.token_mint, a.vault.policy.mint_rules)?;
        require!(args.min_out > 0, VaultError::ZeroAmount);
        let (day_start, reset) = math::roll_day(a.vault.day_start, now);
        let bought = math::check_buy(args.amount_in, if reset { 0 } else { a.vault.bought_today }, &a.vault.policy)?;

        let vault_key = a.vault.key();
        let (wsol_key, token_key, wsol_mint, token_mint) = (a.vault_wsol.key(), a.vault_token.key(), a.wsol_mint.key(), a.token_mint.key());
        guard::fence(ctx.remaining_accounts, &vault_key, [&wsol_key, &token_key])?;
        let (wsol_before, token_before) = (a.vault_wsol.amount, a.vault_token.amount);

        let (config, owner, bump) = (a.vault.config, a.vault.owner, a.vault.bump);
        let seeds: &[&[u8]] = &[VAULT_SEED, config.as_ref(), owner.as_ref(), &[bump]];
        swap_cpi(&a.swap_program.to_account_info(), &a.vault.to_account_info(), ctx.remaining_accounts, args.route_data, seeds)?;

        let wsol_after = guard::after(&ctx.accounts.vault_wsol.to_account_info(), &vault_key, &wsol_mint)?;
        let token_after = guard::after(&ctx.accounts.vault_token.to_account_info(), &vault_key, &token_mint)?;
        let spent = wsol_before.checked_sub(wsol_after).ok_or(VaultError::AccountTampered)?;
        let fee = math::fee_of(spent, fee_bps);
        // The fee comes out of the same budget: swap plus fee never exceed `amount_in`.
        require!(spent.checked_add(fee).ok_or(VaultError::MathOverflow)? <= args.amount_in, VaultError::OverSpent);
        let received = token_after.checked_sub(token_before).ok_or(VaultError::AccountTampered)?;
        require!(received >= args.min_out, VaultError::MinOutNotMet);
        let a = &ctx.accounts;
        pay_fee(&a.token_program.to_account_info(), &a.wsol_mint.to_account_info(), &a.vault_wsol.to_account_info(),
            &a.treasury_wsol.to_account_info(), &a.vault.to_account_info(), fee, seeds)?;

        let receipt = &mut ctx.accounts.receipt;
        receipt.set_inner(Receipt { vault: vault_key, payer: ctx.accounts.executor.key(), created_ts: now, bump: ctx.bumps.receipt });
        let p = &mut ctx.accounts.position;
        let new_position = p.vault == Pubkey::default();
        if new_position {
            p.vault = vault_key;
            p.mint = token_mint;
            p.opened_ts = now;
            p.payer = ctx.accounts.executor.key();
            p.bump = ctx.bumps.position;
        }
        p.amount = p.amount.checked_add(received).ok_or(VaultError::MathOverflow)?;
        p.cost = p.cost.checked_add(spent).ok_or(VaultError::MathOverflow)?;
        let v = &mut ctx.accounts.vault;
        if new_position {
            v.open_positions = v.open_positions.checked_add(1).ok_or(VaultError::MathOverflow)?;
        }
        if reset {
            v.sells_today = 0;
        }
        v.day_start = day_start;
        v.bought_today = bought;
        v.executions = v.executions.checked_add(1).ok_or(VaultError::MathOverflow)?;
        emit!(Bought { vault: vault_key, mint: token_mint, signal: args.signal, spent, fee, received });
        Ok(())
    }

    /// Executor: sell part or all of an automated position for WSOL, within the owner's limits.
    /// Only tokens bought by automation can be sold; the sale must return at least `min_out` and, when the owner set
    /// a sell floor, at least that share of what the sold part cost. Both are checked after the fee.
    pub fn execute_sell<'info>(ctx: Context<'_, '_, 'info, 'info, ExecuteSell<'info>>, args: SellArgs) -> Result<()> {
        sell(ctx, args, false)
    }

    /// Executor: take-profit / stop-loss exit without a leader signal. Only when the owner turned self-exits on in
    /// `Terms`, and only if the sale returns at least `exit_floor_bps` of what the sold part cost (after the fee).
    /// `signal` is chosen by the executor (it keys the replay receipt); the freshness, sell count and every other
    /// rule of `execute_sell` apply unchanged.
    pub fn execute_exit<'info>(ctx: Context<'_, '_, 'info, 'info, ExecuteSell<'info>>, args: SellArgs) -> Result<()> {
        sell(ctx, args, true)
    }

    /// Admin: set the OZRAN fee for automated trades of this config (at most 1 %) and the wallet that receives it.
    /// A vault pays it only while it is at or under the ceiling the vault's owner accepted.
    pub fn set_fee(ctx: Context<SetFee>, treasury: Pubkey, fee_bps: u16) -> Result<()> {
        math::validate_fee(fee_bps, &treasury)?;
        let config = ctx.accounts.config.key();
        ctx.accounts.fee_config.set_inner(FeeConfig { config, treasury, fee_bps, bump: ctx.bumps.fee_config });
        emit!(FeeSet { config, treasury, fee_bps });
        Ok(())
    }

    /// Owner: accept a fee ceiling and set the self-exit floor (0 = self-exits off). Automation needs this once.
    pub fn set_terms(ctx: Context<SetTerms>, max_fee_bps: u16, exit_floor_bps: u32) -> Result<()> {
        math::validate_terms(max_fee_bps, exit_floor_bps)?;
        let vault = ctx.accounts.vault.key();
        ctx.accounts.terms.set_inner(Terms { vault, max_fee_bps, exit_floor_bps, bump: ctx.bumps.terms });
        emit!(TermsSet { vault, max_fee_bps, exit_floor_bps });
        Ok(())
    }

    /// Owner: stop automation from managing one token. The position record closes (rent back to whoever paid it);
    /// the tokens stay in the vault, now as the owner's own, and automation can no longer sell them.
    pub fn close_position(ctx: Context<ClosePosition>) -> Result<()> {
        let v = &mut ctx.accounts.vault;
        v.open_positions = v.open_positions.saturating_sub(1);
        emit!(PositionClosed { vault: v.key(), mint: ctx.accounts.position.mint });
        Ok(())
    }

    /// Anyone: close a receipt older than two days; its rent goes back to whoever paid it. Safe because signals
    /// older than two minutes are refused anyway.
    pub fn close_receipt(ctx: Context<CloseReceipt>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(now >= ctx.accounts.receipt.created_ts.saturating_add(RECEIPT_CLOSE_AFTER_SECONDS), VaultError::ReceiptTooNew);
        Ok(())
    }

    /// Owner: close the vault and return its rent. Needs no open automated positions. Token accounts are separate
    /// (withdraw and close them first); recreating the vault with the same seeds gives access to any left behind.
    pub fn close_vault(ctx: Context<CloseVault>) -> Result<()> {
        require!(ctx.accounts.vault.open_positions == 0, VaultError::OpenPositions);
        emit!(VaultClosed { vault: ctx.accounts.vault.key() });
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED, admin.key().as_ref()], bump)]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ VaultError::NotAdmin)]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
pub struct CreateVault<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    pub config: Account<'info, Config>,
    #[account(init, payer = owner, space = 8 + Vault::INIT_SPACE, seeds = [VAULT_SEED, config.key().as_ref(), owner.key().as_ref()], bump)]
    pub vault: Account<'info, Vault>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OwnerOnly<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ VaultError::NotOwner, has_one = config)]
    pub vault: Account<'info, Vault>,
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    pub owner: Signer<'info>,
    #[account(has_one = owner @ VaultError::NotOwner)]
    pub vault: Account<'info, Vault>,
    #[account(mint::token_program = token_program)]
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(mut, token::mint = mint, token::authority = vault, token::token_program = token_program)]
    pub vault_token: InterfaceAccount<'info, TokenAccount>,
    /// The owner's own associated token account (the app creates it, idempotently, in the same transaction).
    /// Funds can go nowhere else.
    #[account(mut, associated_token::mint = mint, associated_token::authority = owner,
        associated_token::token_program = token_program)]
    pub owner_token: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct CloseTokenAccount<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(has_one = owner @ VaultError::NotOwner)]
    pub vault: Account<'info, Vault>,
    #[account(mut, token::authority = vault, token::token_program = token_program)]
    pub vault_token: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
#[instruction(args: BuyArgs)]
pub struct ExecuteBuy<'info> {
    /// The executor pays the fee and the rent of the receipt and the position.
    #[account(mut)]
    pub executor: Signer<'info>,
    pub config: Account<'info, Config>,
    #[account(mut, has_one = config)]
    pub vault: Account<'info, Vault>,
    #[account(init, payer = executor, space = 8 + Receipt::INIT_SPACE, seeds = [RECEIPT_SEED, vault.key().as_ref(), &args.signal], bump)]
    pub receipt: Account<'info, Receipt>,
    #[account(init_if_needed, payer = executor, space = 8 + Position::INIT_SPACE, seeds = [POSITION_SEED, vault.key().as_ref(), token_mint.key().as_ref()], bump)]
    pub position: Account<'info, Position>,
    #[account(address = config.wsol_mint)]
    pub wsol_mint: Account<'info, SplMint>,
    /// Classic SPL tokens only (Token-2022 extensions such as transfer hooks or permanent delegates are refused).
    pub token_mint: Account<'info, SplMint>,
    #[account(mut, associated_token::mint = wsol_mint, associated_token::authority = vault, associated_token::token_program = token_program)]
    pub vault_wsol: Account<'info, SplTokenAccount>,
    #[account(mut, associated_token::mint = token_mint, associated_token::authority = vault, associated_token::token_program = token_program)]
    pub vault_token: Account<'info, SplTokenAccount>,
    /// CHECK: must be one of the config's swap programs (checked in the handler).
    #[account(executable)]
    pub swap_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    /// Stage C: what the owner accepted (fee ceiling, self-exit floor).
    #[account(seeds = [TERMS_SEED, vault.key().as_ref()], bump = terms.bump)]
    pub terms: Box<Account<'info, Terms>>,
    #[account(seeds = [FEE_SEED, config.key().as_ref()], bump = fee_config.bump)]
    pub fee_config: Box<Account<'info, FeeConfig>>,
    /// The fee treasury's WSOL account (the executor creates it, idempotently, in the same transaction).
    #[account(mut, associated_token::mint = wsol_mint, associated_token::authority = fee_config.treasury, associated_token::token_program = token_program)]
    pub treasury_wsol: Box<Account<'info, SplTokenAccount>>,
}

#[derive(Accounts)]
#[instruction(args: SellArgs)]
pub struct ExecuteSell<'info> {
    #[account(mut)]
    pub executor: Signer<'info>,
    pub config: Account<'info, Config>,
    #[account(mut, has_one = config)]
    pub vault: Account<'info, Vault>,
    #[account(init, payer = executor, space = 8 + Receipt::INIT_SPACE, seeds = [RECEIPT_SEED, vault.key().as_ref(), &args.signal], bump)]
    pub receipt: Account<'info, Receipt>,
    #[account(mut, seeds = [POSITION_SEED, vault.key().as_ref(), token_mint.key().as_ref()], bump = position.bump,
        constraint = position.vault == vault.key() && position.mint == token_mint.key() @ VaultError::NoPosition)]
    pub position: Account<'info, Position>,
    /// CHECK: receives the position's rent when a full exit closes it; must be who paid it.
    #[account(mut, address = position.payer)]
    pub position_payer: UncheckedAccount<'info>,
    #[account(address = config.wsol_mint)]
    pub wsol_mint: Account<'info, SplMint>,
    pub token_mint: Account<'info, SplMint>,
    #[account(mut, associated_token::mint = wsol_mint, associated_token::authority = vault, associated_token::token_program = token_program)]
    pub vault_wsol: Account<'info, SplTokenAccount>,
    #[account(mut, associated_token::mint = token_mint, associated_token::authority = vault, associated_token::token_program = token_program)]
    pub vault_token: Account<'info, SplTokenAccount>,
    /// CHECK: must be one of the config's swap programs (checked in the handler).
    #[account(executable)]
    pub swap_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    /// Stage C: what the owner accepted (fee ceiling, self-exit floor).
    #[account(seeds = [TERMS_SEED, vault.key().as_ref()], bump = terms.bump)]
    pub terms: Box<Account<'info, Terms>>,
    #[account(seeds = [FEE_SEED, config.key().as_ref()], bump = fee_config.bump)]
    pub fee_config: Box<Account<'info, FeeConfig>>,
    /// The fee treasury's WSOL account (the executor creates it, idempotently, in the same transaction).
    #[account(mut, associated_token::mint = wsol_mint, associated_token::authority = fee_config.treasury, associated_token::token_program = token_program)]
    pub treasury_wsol: Box<Account<'info, SplTokenAccount>>,
}

#[derive(Accounts)]
pub struct SetFee<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(has_one = admin @ VaultError::NotAdmin)]
    pub config: Account<'info, Config>,
    #[account(init_if_needed, payer = admin, space = 8 + FeeConfig::INIT_SPACE, seeds = [FEE_SEED, config.key().as_ref()], bump)]
    pub fee_config: Account<'info, FeeConfig>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetTerms<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(has_one = owner @ VaultError::NotOwner)]
    pub vault: Account<'info, Vault>,
    #[account(init_if_needed, payer = owner, space = 8 + Terms::INIT_SPACE, seeds = [TERMS_SEED, vault.key().as_ref()], bump)]
    pub terms: Account<'info, Terms>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClosePosition<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ VaultError::NotOwner)]
    pub vault: Account<'info, Vault>,
    #[account(mut, close = position_payer, seeds = [POSITION_SEED, vault.key().as_ref(), position.mint.as_ref()], bump = position.bump,
        constraint = position.vault == vault.key() @ VaultError::NoPosition)]
    pub position: Account<'info, Position>,
    /// CHECK: receives the position's rent; must be who paid it.
    #[account(mut, address = position.payer)]
    pub position_payer: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct CloseReceipt<'info> {
    /// CHECK: receives the rent; must be the receipt's payer.
    #[account(mut)]
    pub payer: UncheckedAccount<'info>,
    #[account(mut, close = payer, has_one = payer)]
    pub receipt: Account<'info, Receipt>,
}

#[derive(Accounts)]
pub struct CloseVault<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, close = owner, has_one = owner @ VaultError::NotOwner)]
    pub vault: Account<'info, Vault>,
}

#[event]
pub struct PausedAll { pub config: Pubkey, pub paused: bool }
#[event]
pub struct ExecutorRevoked { pub config: Pubkey, pub executor: Pubkey }
#[event]
pub struct VaultCreated { pub vault: Pubkey, pub owner: Pubkey }
#[event]
pub struct PolicySet { pub vault: Pubkey, pub policy: Policy }
#[event]
pub struct ExecutorSet { pub vault: Pubkey, pub executor: Pubkey }
#[event]
pub struct Paused { pub vault: Pubkey, pub paused: bool }
#[event]
pub struct Withdrawn { pub vault: Pubkey, pub mint: Pubkey, pub amount: u64 }
#[event]
pub struct VaultClosed { pub vault: Pubkey }
#[event]
pub struct Bought { pub vault: Pubkey, pub mint: Pubkey, pub signal: [u8; 32], pub spent: u64, pub fee: u64, pub received: u64 }
#[event]
pub struct Sold { pub vault: Pubkey, pub mint: Pubkey, pub signal: [u8; 32], pub sold: u64, pub received: u64, pub fee: u64, pub closed: bool, pub exit: bool }
#[event]
pub struct FeeSet { pub config: Pubkey, pub treasury: Pubkey, pub fee_bps: u16 }
#[event]
pub struct TermsSet { pub vault: Pubkey, pub max_fee_bps: u16, pub exit_floor_bps: u32 }
#[event]
pub struct PositionClosed { pub vault: Pubkey, pub mint: Pubkey }
