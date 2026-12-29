use anchor_lang::prelude::*;

pub const CONFIG_SEED: &[u8] = b"config";
pub const VAULT_SEED: &[u8] = b"vault";

/// Most executor keys an admin can revoke in one config. A leak response, not a list that grows forever.
pub const MAX_REVOKED: usize = 8;
/// Longest automation period the owner can sign for. After it, execution stops until the owner signs again.
pub const MAX_EXPIRY_SECONDS: i64 = 30 * 86_400;
/// Hard ceiling on the daily buy cap (lamports). Matches the app's ceiling for Swig automation (5 SOL).
pub const MAX_DAILY_BUY_LAMPORTS: u64 = 5_000_000_000;
pub const MAX_DAILY_SELLS: u8 = 50;
pub const DAY_SECONDS: i64 = 86_400;

/// Mint rules (bit flags in `Policy::mint_rules`).
pub const RULE_NO_FREEZE_AUTHORITY: u8 = 1;
pub const RULE_NO_MINT_AUTHORITY: u8 = 2;

/// One deployment's settings. Seeds include the admin, so anyone may create a config, but a vault is bound to the
/// config chosen when it was created and nobody can change that later. A config made by someone else affects no
/// vault that did not choose it.
#[account]
#[derive(InitSpace)]
pub struct Config {
    /// Stop-only powers: `admin_set_paused_all` and `admin_revoke`. There is no admin instruction that moves funds.
    pub admin: Pubkey,
    pub paused_all: bool,
    pub revoked: [Pubkey; MAX_REVOKED],
    /// The only programs the vault may call for a swap. Fixed at creation (devnet: Raydium CPMM; mainnet: Jupiter).
    pub swap_programs: [Pubkey; 2],
    pub wsol_mint: Pubkey,
    pub bump: u8,
}

impl Config {
    pub fn is_revoked(&self, key: &Pubkey) -> bool {
        self.revoked.iter().any(|k| k == key)
    }
    pub fn is_swap_program(&self, key: &Pubkey) -> bool {
        *key != Pubkey::default() && self.swap_programs.iter().any(|k| k == key)
    }
}

/// Limits the owner signs. Only `set_policy` (owner) changes them.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, PartialEq, Eq, Debug)]
pub struct Policy {
    /// Most lamports one automated buy may spend.
    pub max_buy: u64,
    /// Most lamports automated buys may spend in one day window.
    pub daily_buy_cap: u64,
    /// Most automated sells in one day window (0 = sells off).
    pub daily_sell_count: u8,
    /// Unix time after which nothing executes. At most 30 days after `set_policy`.
    pub expires_at: i64,
    pub allow_sells: bool,
    /// 0 = off. Otherwise a sell must return at least this share (bps) of the position's cost for the sold part.
    pub sell_floor_bps: u16,
    pub mint_rules: u8,
}

/// One user's vault. Tokens sit in associated token accounts owned by this PDA; only the program can sign for it.
#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub owner: Pubkey,
    pub config: Pubkey,
    /// The key the owner authorised to swap. `Pubkey::default()` = automation off.
    pub executor: Pubkey,
    pub paused: bool,
    pub policy: Policy,
    pub day_start: i64,
    pub bought_today: u64,
    pub sells_today: u8,
    pub executions: u64,
    /// Open automated positions. `close_vault` needs this to be zero.
    pub open_positions: u32,
    pub bump: u8,
}

pub const RECEIPT_SEED: &[u8] = b"exec";
pub const POSITION_SEED: &[u8] = b"pos";
/// A signal older (or further in the future) than this is refused, so a closed receipt can never let it run again.
pub const MAX_SIGNAL_AGE_SECONDS: i64 = 120;
/// Receipts can be closed (rent back to whoever paid) only after this. Far longer than the freshness window.
pub const RECEIPT_CLOSE_AFTER_SECONDS: i64 = 2 * 86_400;

/// One per (vault, signal). Its existence is the replay guard.
#[account]
#[derive(InitSpace)]
pub struct Receipt {
    pub vault: Pubkey,
    pub payer: Pubkey,
    pub created_ts: i64,
    pub bump: u8,
}

/// Tokens bought by automation for one mint. Only these can be sold by automation, never tokens the owner
/// deposited by hand.
#[account]
#[derive(InitSpace)]
pub struct Position {
    pub vault: Pubkey,
    pub mint: Pubkey,
    /// Token base units received by automated buys, minus those sold.
    pub amount: u64,
    /// Lamports paid for `amount` (reduced pro rata when part of it is sold).
    pub cost: u64,
    pub opened_ts: i64,
    /// Who paid the rent; gets it back when the position closes.
    pub payer: Pubkey,
    pub bump: u8,
}

// ---- Stage C: OZRAN fee and owner terms ----

pub const FEE_SEED: &[u8] = b"fee";
pub const TERMS_SEED: &[u8] = b"terms";
/// Hard ceiling on the OZRAN fee for automated trades: 1 %. No instruction can set more.
pub const MAX_FEE_BPS: u16 = 100;
/// Highest self-exit floor an owner can set: 10× the cost (a take-profit of +900 %).
pub const MAX_EXIT_FLOOR_BPS: u32 = 100_000;

/// The OZRAN fee for one config. Only the config's admin sets it, never above `MAX_FEE_BPS`. A vault pays it only up
/// to the ceiling its owner accepted in `Terms`; above that, executions are refused.
#[account]
#[derive(InitSpace)]
pub struct FeeConfig {
    pub config: Pubkey,
    /// Wallet that receives the fee (in WSOL, to its associated token account).
    pub treasury: Pubkey,
    pub fee_bps: u16,
    pub bump: u8,
}

/// What one vault's owner accepted, signed by the owner only.
#[account]
#[derive(InitSpace)]
pub struct Terms {
    pub vault: Pubkey,
    /// Most OZRAN fee (bps) the owner accepts on automated trades. Executions are refused while the config's fee is higher.
    pub max_fee_bps: u16,
    /// 0 = self-exits off. Otherwise the executor may sell an automated position without a leader signal (take-profit
    /// or stop-loss), but only if the sale returns at least this share (bps) of what the sold part cost.
    pub exit_floor_bps: u32,
    pub bump: u8,
}
