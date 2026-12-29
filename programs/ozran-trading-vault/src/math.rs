//! Pure rules, unit-tested on the host.

use crate::errors::VaultError;
use crate::state::*;
use anchor_lang::prelude::*;

pub fn validate_policy(p: &Policy, now: i64) -> Result<()> {
    require!(p.max_buy > 0 && p.max_buy <= p.daily_buy_cap, VaultError::InvalidPolicy);
    require!(p.daily_buy_cap <= MAX_DAILY_BUY_LAMPORTS, VaultError::InvalidPolicy);
    require!(p.expires_at > now && p.expires_at <= now.saturating_add(MAX_EXPIRY_SECONDS), VaultError::InvalidExpiry);
    require!(p.sell_floor_bps <= 10_000, VaultError::InvalidPolicy);
    require!(p.mint_rules & !(RULE_NO_FREEZE_AUTHORITY | RULE_NO_MINT_AUTHORITY) == 0, VaultError::InvalidPolicy);
    if p.allow_sells {
        require!(p.daily_sell_count > 0 && p.daily_sell_count <= MAX_DAILY_SELLS, VaultError::InvalidPolicy);
    } else {
        require!(p.daily_sell_count == 0, VaultError::InvalidPolicy);
    }
    Ok(())
}

/// Day window: starts at the first execution and resets 24 h later. Returns the (possibly new) window start and
/// whether the counters must be reset.
pub fn roll_day(day_start: i64, now: i64) -> (i64, bool) {
    if now >= day_start.saturating_add(DAY_SECONDS) || now < day_start {
        (now, true)
    } else {
        (day_start, false)
    }
}

/// New `bought_today` after a buy of `amount`, or an error if it breaks a cap.
pub fn check_buy(amount: u64, bought_today: u64, p: &Policy) -> Result<u64> {
    require!(amount > 0, VaultError::ZeroAmount);
    require!(amount <= p.max_buy, VaultError::OverLimit);
    let total = bought_today.checked_add(amount).ok_or(VaultError::MathOverflow)?;
    require!(total <= p.daily_buy_cap, VaultError::OverLimit);
    Ok(total)
}

/// `|now − signal_ts| ≤ MAX_SIGNAL_AGE_SECONDS`.
pub fn is_fresh(signal_ts: i64, now: i64) -> bool {
    now.checked_sub(signal_ts).is_some_and(|d| d.abs() <= MAX_SIGNAL_AGE_SECONDS)
}

/// What a sell of `share_bps` of a position takes from the vault, and how much of the position it closes.
/// Returns `(amount_in, position_reduction)`. A full exit (10000) closes the whole position even when the owner
/// has withdrawn some of its tokens; the sale is then capped at what the vault still holds.
pub fn sell_amount(position_amount: u64, share_bps: u16, vault_balance: u64) -> Result<(u64, u64)> {
    require!((1..=10_000).contains(&share_bps), VaultError::InvalidShare);
    require!(position_amount > 0, VaultError::NoPosition);
    let target = if share_bps == 10_000 {
        position_amount
    } else {
        ((position_amount as u128) * (share_bps as u128) / 10_000) as u64
    };
    let amount_in = target.min(vault_balance);
    require!(amount_in > 0, VaultError::NoPosition);
    let reduce = if share_bps == 10_000 { position_amount } else { amount_in };
    Ok((amount_in, reduce))
}

/// `cost × part / whole`, rounded down. Used for the cost share of a partial sale.
pub fn pro_rata(cost: u64, part: u64, whole: u64) -> Result<u64> {
    require!(whole > 0 && part <= whole, VaultError::MathOverflow);
    Ok(((cost as u128) * (part as u128) / (whole as u128)) as u64)
}

/// Lamports a sale must return under the owner's floor (0 when the floor is off).
pub fn floor_out(cost_of_sold: u64, floor_bps: u16) -> u64 {
    ((cost_of_sold as u128) * (floor_bps as u128) / 10_000) as u64
}

/// OZRAN fee on `amount` at `fee_bps`, rounded down (never more than the stated rate).
pub fn fee_of(amount: u64, fee_bps: u16) -> u64 {
    ((amount as u128) * (fee_bps as u128) / 10_000) as u64
}

/// Lamports a self-exit must return: `cost × exit_floor_bps / 10000`, saturating (the floor may exceed the cost).
pub fn exit_floor(cost_of_sold: u64, exit_floor_bps: u32) -> u64 {
    let v = (cost_of_sold as u128) * (exit_floor_bps as u128) / 10_000;
    if v > u64::MAX as u128 { u64::MAX } else { v as u64 }
}

pub fn validate_fee(fee_bps: u16, treasury: &Pubkey) -> Result<()> {
    require!(fee_bps <= MAX_FEE_BPS && *treasury != Pubkey::default(), VaultError::InvalidFee);
    Ok(())
}

pub fn validate_terms(max_fee_bps: u16, exit_floor_bps: u32) -> Result<()> {
    require!(max_fee_bps <= MAX_FEE_BPS, VaultError::InvalidFee);
    require!(exit_floor_bps <= MAX_EXIT_FLOOR_BPS, VaultError::InvalidTerms);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000;
    fn good() -> Policy {
        Policy { max_buy: 100_000_000, daily_buy_cap: 500_000_000, daily_sell_count: 5, expires_at: NOW + 7 * 86_400,
            allow_sells: true, sell_floor_bps: 0, mint_rules: RULE_NO_FREEZE_AUTHORITY | RULE_NO_MINT_AUTHORITY }
    }

    #[test]
    fn policy_rules() {
        assert!(validate_policy(&good(), NOW).is_ok());
        let bad = |f: fn(&mut Policy)| { let mut p = good(); f(&mut p); validate_policy(&p, NOW).is_err() };
        assert!(bad(|p| p.max_buy = 0));
        assert!(bad(|p| p.max_buy = p.daily_buy_cap + 1));
        assert!(bad(|p| { p.daily_buy_cap = MAX_DAILY_BUY_LAMPORTS + 1; }));
        assert!(bad(|p| p.expires_at = NOW));
        assert!(bad(|p| p.expires_at = NOW + MAX_EXPIRY_SECONDS + 1));
        assert!(bad(|p| p.sell_floor_bps = 10_001));
        assert!(bad(|p| p.mint_rules = 4));
        assert!(bad(|p| p.daily_sell_count = 0));
        assert!(bad(|p| p.daily_sell_count = MAX_DAILY_SELLS + 1));
        assert!(bad(|p| p.allow_sells = false)); // count must then be 0
        let mut p = good();
        p.allow_sells = false;
        p.daily_sell_count = 0;
        assert!(validate_policy(&p, NOW).is_ok());
        p.expires_at = NOW + MAX_EXPIRY_SECONDS;
        assert!(validate_policy(&p, NOW).is_ok());
    }

    #[test]
    fn day_window() {
        assert_eq!(roll_day(0, NOW), (NOW, true));
        assert_eq!(roll_day(NOW, NOW + DAY_SECONDS - 1), (NOW, false));
        assert_eq!(roll_day(NOW, NOW + DAY_SECONDS), (NOW + DAY_SECONDS, true));
        assert_eq!(roll_day(NOW, NOW - 1), (NOW - 1, true));
    }

    #[test]
    fn freshness() {
        assert!(is_fresh(NOW, NOW));
        assert!(is_fresh(NOW - MAX_SIGNAL_AGE_SECONDS, NOW));
        assert!(is_fresh(NOW + MAX_SIGNAL_AGE_SECONDS, NOW));
        assert!(!is_fresh(NOW - MAX_SIGNAL_AGE_SECONDS - 1, NOW));
        assert!(!is_fresh(NOW + MAX_SIGNAL_AGE_SECONDS + 1, NOW));
        assert!(!is_fresh(i64::MIN, NOW));
        assert!(!is_fresh(i64::MAX, NOW));
    }

    #[test]
    fn sell_sizing() {
        assert_eq!(sell_amount(1_000, 5_000, 1_000).unwrap(), (500, 500));
        assert_eq!(sell_amount(1_000, 10_000, 1_000).unwrap(), (1_000, 1_000));
        // Owner withdrew 400: half is still 500 of the position but only 600 are there; a full exit closes it all.
        assert_eq!(sell_amount(1_000, 5_000, 600).unwrap(), (500, 500));
        assert_eq!(sell_amount(1_000, 10_000, 600).unwrap(), (600, 1_000));
        // Owner deposited extra tokens by hand: never sold.
        assert_eq!(sell_amount(1_000, 10_000, 5_000).unwrap(), (1_000, 1_000));
        assert!(sell_amount(1_000, 0, 1_000).is_err());
        assert!(sell_amount(1_000, 10_001, 1_000).is_err());
        assert!(sell_amount(0, 5_000, 1_000).is_err());
        assert!(sell_amount(1, 1, 1_000).is_err()); // rounds to nothing
        assert!(sell_amount(1_000, 10_000, 0).is_err());
        assert_eq!(sell_amount(u64::MAX, 9_999, u64::MAX).unwrap().0, ((u64::MAX as u128) * 9_999 / 10_000) as u64);
    }

    #[test]
    fn cost_and_floor() {
        assert_eq!(pro_rata(300, 1, 3).unwrap(), 100);
        assert_eq!(pro_rata(u64::MAX, u64::MAX, u64::MAX).unwrap(), u64::MAX);
        assert!(pro_rata(1, 2, 1).is_err());
        assert!(pro_rata(1, 0, 0).is_err());
        assert_eq!(floor_out(1_000, 0), 0);
        assert_eq!(floor_out(1_000, 5_000), 500);
        assert_eq!(floor_out(u64::MAX, 10_000), u64::MAX);
    }

    #[test]
    fn buy_caps() {
        let p = good();
        assert_eq!(check_buy(100_000_000, 0, &p).unwrap(), 100_000_000);
        assert!(check_buy(0, 0, &p).is_err());
        assert!(check_buy(100_000_001, 0, &p).is_err());
        assert_eq!(check_buy(100_000_000, 400_000_000, &p).unwrap(), 500_000_000);
        assert!(check_buy(1, 500_000_000, &p).is_err());
        assert!(check_buy(1, u64::MAX, &p).is_err());
    }

    #[test]
    fn fees_and_exit_floor() {
        assert_eq!(fee_of(1_000_000, 30), 3_000);
        assert_eq!(fee_of(1_000_000, 0), 0);
        assert_eq!(fee_of(333, 30), 0); // rounds down
        assert_eq!(fee_of(u64::MAX, MAX_FEE_BPS), u64::MAX / 100);
        assert_eq!(exit_floor(1_000, 7_000), 700);
        assert_eq!(exit_floor(1_000, 15_000), 1_500);
        assert_eq!(exit_floor(u64::MAX, MAX_EXIT_FLOOR_BPS), u64::MAX);
        let t = Pubkey::new_unique();
        assert!(validate_fee(MAX_FEE_BPS, &t).is_ok());
        assert!(validate_fee(MAX_FEE_BPS + 1, &t).is_err());
        assert!(validate_fee(0, &Pubkey::default()).is_err());
        assert!(validate_terms(MAX_FEE_BPS, MAX_EXIT_FLOOR_BPS).is_ok());
        assert!(validate_terms(MAX_FEE_BPS + 1, 0).is_err());
        assert!(validate_terms(0, MAX_EXIT_FLOOR_BPS + 1).is_err());
    }
}
