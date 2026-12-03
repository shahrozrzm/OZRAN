use anchor_lang::prelude::*;

pub const SALE_SEED: &[u8] = b"sale";
pub const TOKEN_VAULT_SEED: &[u8] = b"token_vault";
pub const QUOTE_VAULT_SEED: &[u8] = b"quote_vault";
pub const CONTRIBUTION_SEED: &[u8] = b"contribution";

/// One token sale. Funds sit in program-owned vaults whose only authority is this account (a PDA):
/// no person, including the creator and OZRAN, can move them except through the instructions below.
#[account]
#[derive(InitSpace)]
pub struct Sale {
    pub creator: Pubkey,
    /// Caller-chosen id so one creator can run several sales.
    pub sale_id: u64,
    pub token_mint: Pubkey,
    pub quote_mint: Pubkey,
    /// Wallet (or multisig vault) whose associated token account receives the raised funds. Fixed at creation.
    /// Paying to an associated account means nobody can block finalisation by closing the destination.
    pub treasury: Pubkey,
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
    /// Sale tokens deposited at creation: tokens_for(hard_cap).
    pub tokens_deposited: u64,
    pub total_raised: u64,
    pub contributors: u32,
    pub finalized: bool,
    pub finalized_ts: i64,
    pub cancelled: bool,
    /// Set once the creator has reclaimed the deposit after a failed or cancelled sale.
    pub deposit_reclaimed: bool,
    pub bump: u8,
    pub token_vault_bump: u8,
    pub quote_vault_bump: u8,
}

impl Sale {
    /// Failed: ended (or cancelled) without reaching the soft cap, or cancelled at any point before finalisation.
    pub fn failed(&self, now: i64) -> bool {
        !self.finalized && (self.cancelled || (now >= self.end_ts && self.total_raised < self.soft_cap))
    }
}

#[account]
#[derive(InitSpace)]
pub struct Contribution {
    pub sale: Pubkey,
    pub contributor: Pubkey,
    pub amount: u64,
    pub claimed: u64,
    pub refunded: bool,
    pub bump: u8,
}
