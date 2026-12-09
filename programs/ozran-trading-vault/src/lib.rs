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
//! Status: stage S1 (vault, withdraw, policy, executor, pause). NOT AUDITED. Devnet only until an independent audit.

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, CloseAccount, Mint, TokenAccount, TokenInterface, TransferChecked};

pub mod errors;
pub mod math;
pub mod state;

use errors::VaultError;
use state::*;

declare_id!("6gTobccQzyBQFSoEXSJK1NXz61rumfHj3fRHKSBskNp9");

/// Programs a vault must never be allowed to call as a "swap": with the vault as signer, a direct call to any of
/// them could move vault funds or change account authorities.
fn forbidden_swap_program(key: &Pubkey) -> bool {
    *key == anchor_spl::token::ID
        || *key == anchor_spl::token_2022::ID
        || *key == anchor_spl::associated_token::ID
        || *key == anchor_lang::system_program::ID
        || *key == crate::ID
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
