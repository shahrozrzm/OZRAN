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
    // Fields below were added after the first devnet deployment. They sit at the end so the layout of
    // every field above is unchanged; sales created before them cannot be read by this version.
    /// Optional key that may pause and resume contributions. It cannot move funds, cancel, block refunds,
    /// claims or finalisation. Pubkey::default() means the sale has no guardian.
    pub guardian: Pubkey,
    /// While true, `contribute` is rejected. Nothing else is affected.
    pub paused: bool,
    /// Σ tokens_for(contribution) over every contributor: what the token vault owes after finalisation.
    pub total_entitled: u64,
    /// Sale tokens paid out by `claim`.
    pub total_claimed: u64,
    /// Quote tokens paid out by `refund`.
    pub total_refunded: u64,
}

impl Sale {
    /// Failed: ended (or cancelled) without reaching the soft cap, or cancelled at any point before finalisation.
    pub fn failed(&self, now: i64) -> bool {
        !self.finalized && (self.cancelled || (now >= self.end_ts && self.total_raised < self.soft_cap))
    }

    pub fn has_guardian(&self) -> bool {
        self.guardian != Pubkey::default()
    }

    /// Sale tokens in the vault that belong to contributors or (before reclaim) to the creator's deposit.
    /// Anything above this is surplus (rounding dust or tokens sent to the vault by mistake).
    pub fn tokens_owed(&self, vault_amount: u64, now: i64) -> Option<u64> {
        if self.finalized {
            self.total_entitled.checked_sub(self.total_claimed)
        } else if self.failed(now) {
            // Before reclaim the whole vault is the creator's deposit; reclaim_deposit takes it all.
            Some(if self.deposit_reclaimed { 0 } else { vault_amount })
        } else {
            None
        }
    }

    /// Quote tokens in the vault still owed to contributors: none after finalisation (it all went to the treasury),
    /// every unrefunded contribution after a failure.
    pub fn quote_owed(&self, now: i64) -> Option<u64> {
        if self.finalized {
            Some(0)
        } else if self.failed(now) {
            self.total_raised.checked_sub(self.total_refunded)
        } else {
            None
        }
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
