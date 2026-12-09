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
    fn buy_caps() {
        let p = good();
        assert_eq!(check_buy(100_000_000, 0, &p).unwrap(), 100_000_000);
        assert!(check_buy(0, 0, &p).is_err());
        assert!(check_buy(100_000_001, 0, &p).is_err());
        assert_eq!(check_buy(100_000_000, 400_000_000, &p).unwrap(), 500_000_000);
        assert!(check_buy(1, 500_000_000, &p).is_err());
        assert!(check_buy(1, u64::MAX, &p).is_err());
    }
}
