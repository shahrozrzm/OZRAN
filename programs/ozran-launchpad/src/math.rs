//! Pure sale arithmetic. No accounts, no clock: everything here is unit-tested on the host.
//!
//! Invariant the program relies on: the token vault always holds at least the sum of every
//! contributor's entitlement. Entitlements are rounded down per contributor, and the deposit
//! is `tokens_for(hard_cap)`, so `Σ floor(aᵢ·r) ≤ floor(Σaᵢ·r) ≤ floor(hard_cap·r)`.

use crate::errors::LaunchpadError;
use anchor_lang::prelude::*;

pub const BPS: u64 = 10_000;

/// Tokens (sale-mint base units) bought by `quote` (quote-mint base units) at `rate_num / rate_den` tokens per quote unit. Rounds down.
pub fn tokens_for(quote: u64, rate_num: u64, rate_den: u64) -> Result<u64> {
    require!(rate_num > 0 && rate_den > 0, LaunchpadError::InvalidPrice);
    let v = (quote as u128)
        .checked_mul(rate_num as u128)
        .ok_or(LaunchpadError::MathOverflow)?
        / rate_den as u128;
    u64::try_from(v).map_err(|_| error!(LaunchpadError::MathOverflow))
}

/// Sale timeline and limits, checked once when a sale is created.
pub struct SaleParams {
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
}

/// Longest allowed sale (90 days) and vesting schedule (4 years): guards against typos that would lock funds for decades.
pub const MAX_SALE_SECONDS: i64 = 90 * 24 * 3600;
pub const MAX_VESTING_SECONDS: i64 = 4 * 365 * 24 * 3600;
/// How far in the past `start_ts` may be at creation: room for clock skew between the wallet and the cluster, no more.
pub const MAX_START_SKEW_SECONDS: i64 = 600;

pub fn validate_params(p: &SaleParams, now: i64) -> Result<()> {
    require!(p.rate_num > 0 && p.rate_den > 0, LaunchpadError::InvalidPrice);
    require!(p.hard_cap > 0 && p.soft_cap <= p.hard_cap, LaunchpadError::InvalidCaps);
    require!(p.min_contribution > 0 && p.min_contribution <= p.max_per_wallet && p.max_per_wallet <= p.hard_cap, LaunchpadError::InvalidLimits);
    require!(p.end_ts > p.start_ts && p.end_ts > now, LaunchpadError::InvalidSchedule);
    require!(p.start_ts >= now.saturating_sub(MAX_START_SKEW_SECONDS), LaunchpadError::InvalidSchedule);
    require!(p.end_ts - p.start_ts <= MAX_SALE_SECONDS, LaunchpadError::InvalidSchedule);
    require!(p.tge_bps as u64 <= BPS, LaunchpadError::InvalidVesting);
    require!(p.cliff_seconds >= 0 && p.vesting_seconds >= 0, LaunchpadError::InvalidVesting);
    require!(p.cliff_seconds.checked_add(p.vesting_seconds).is_some_and(|t| t <= MAX_VESTING_SECONDS), LaunchpadError::InvalidVesting);
    // Fully locked tokens with no schedule would never unlock.
    require!(p.tge_bps as u64 == BPS || p.vesting_seconds > 0 || p.cliff_seconds > 0, LaunchpadError::InvalidVesting);
    // Every contribution must buy at least one base unit, otherwise contributors could pay for nothing.
    require!(tokens_for(p.min_contribution, p.rate_num, p.rate_den)? > 0, LaunchpadError::InvalidPrice);
    tokens_for(p.hard_cap, p.rate_num, p.rate_den)?;
    Ok(())
}

/// Checks one contribution against the sale's limits. Returns the new totals (sale, wallet).
pub fn check_contribution(
    amount: u64,
    raised: u64,
    wallet_total: u64,
    min_contribution: u64,
    max_per_wallet: u64,
    hard_cap: u64,
) -> Result<(u64, u64)> {
    require!(amount > 0, LaunchpadError::BelowMinimum);
    let remaining = hard_cap.checked_sub(raised).ok_or(LaunchpadError::MathOverflow)?;
    require!(remaining > 0, LaunchpadError::HardCapReached);
    // The last contribution may be smaller than the minimum if that is all the room left.
    require!(amount >= min_contribution || amount == remaining, LaunchpadError::BelowMinimum);
    require!(amount <= remaining, LaunchpadError::ExceedsHardCap);
    let new_wallet = wallet_total.checked_add(amount).ok_or(LaunchpadError::MathOverflow)?;
    require!(new_wallet <= max_per_wallet, LaunchpadError::ExceedsWalletLimit);
    Ok((raised + amount, new_wallet))
}

/// Amount of `entitlement` unlocked at `now`: `tge_bps` at finalisation, the rest linearly over
/// `vesting_seconds` after a `cliff_seconds` wait. Never decreases, never exceeds the entitlement.
pub fn vested(entitlement: u64, tge_bps: u16, finalized_ts: i64, cliff_seconds: i64, vesting_seconds: i64, now: i64) -> u64 {
    if now < finalized_ts {
        return 0;
    }
    let tge = (entitlement as u128 * tge_bps as u128 / BPS as u128) as u64;
    let unlock_start = finalized_ts.saturating_add(cliff_seconds);
    if now < unlock_start {
        return tge;
    }
    if vesting_seconds == 0 {
        return entitlement;
    }
    let elapsed = (now - unlock_start).min(vesting_seconds) as u128;
    let rest = (entitlement - tge) as u128;
    tge + (rest * elapsed / vesting_seconds as u128) as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params() -> SaleParams {
        SaleParams {
            rate_num: 1_000, rate_den: 1, soft_cap: 50, hard_cap: 100, min_contribution: 5, max_per_wallet: 40,
            start_ts: 1_000, end_ts: 2_000, tge_bps: 2_500, cliff_seconds: 100, vesting_seconds: 1_000,
        }
    }

    #[test]
    fn price_rounds_down_and_rejects_zero() {
        assert_eq!(tokens_for(3, 2, 3).unwrap(), 2);
        assert_eq!(tokens_for(1, 1, 3).unwrap(), 0);
        assert!(tokens_for(1, 0, 1).is_err());
        assert!(tokens_for(1, 1, 0).is_err());
        assert!(tokens_for(u64::MAX, u64::MAX, 1).is_err());
        assert_eq!(tokens_for(u64::MAX, 1, 1).unwrap(), u64::MAX);
    }

    #[test]
    fn rounding_never_overdraws_the_vault() {
        // Many odd-sized contributions at an awkward rate: the sum of entitlements fits the deposit.
        let (num, den, cap) = (7u64, 3u64, 1_000_000u64);
        let deposit = tokens_for(cap, num, den).unwrap();
        let mut raised = 0u64;
        let mut owed = 0u64;
        let mut a = 1u64;
        while raised + a <= cap {
            owed += tokens_for(a, num, den).unwrap();
            raised += a;
            a = a * 31 % 9_973 + 1;
        }
        assert!(owed <= tokens_for(raised, num, den).unwrap());
        assert!(tokens_for(raised, num, den).unwrap() <= deposit);
    }

    #[test]
    fn validates_parameters() {
        assert!(validate_params(&params(), 0).is_ok());
        #[allow(clippy::type_complexity)]
        let bad: Vec<Box<dyn Fn(&mut SaleParams)>> = vec![
            Box::new(|p| p.rate_num = 0),
            Box::new(|p| p.soft_cap = 101),
            Box::new(|p| p.hard_cap = 0),
            Box::new(|p| p.min_contribution = 0),
            Box::new(|p| p.min_contribution = 41),
            Box::new(|p| p.max_per_wallet = 101),
            Box::new(|p| p.end_ts = 1_000),
            Box::new(|p| p.end_ts = p.start_ts + MAX_SALE_SECONDS + 1),
            Box::new(|p| p.tge_bps = 10_001),
            Box::new(|p| p.cliff_seconds = -1),
            Box::new(|p| p.vesting_seconds = MAX_VESTING_SECONDS),
            Box::new(|p| { p.tge_bps = 0; p.cliff_seconds = 0; p.vesting_seconds = 0; }),
            Box::new(|p| { p.rate_num = 1; p.rate_den = 10; }), // min contribution buys nothing
        ];
        for (i, f) in bad.iter().enumerate() {
            let mut p = params();
            f(&mut p);
            assert!(validate_params(&p, 0).is_err(), "case {i} should fail");
        }
        assert!(validate_params(&params(), 2_000).is_err(), "sale already over");
    }

    #[test]
    fn contribution_limits() {
        assert_eq!(check_contribution(10, 0, 0, 5, 40, 100).unwrap(), (10, 10));
        assert!(check_contribution(4, 0, 0, 5, 40, 100).is_err(), "below minimum");
        assert!(check_contribution(0, 0, 0, 5, 40, 100).is_err());
        assert!(check_contribution(31, 0, 10, 5, 40, 100).is_err(), "wallet limit");
        assert!(check_contribution(11, 90, 0, 5, 40, 100).is_err(), "hard cap");
        assert!(check_contribution(1, 100, 0, 5, 40, 100).is_err(), "sold out");
        assert_eq!(check_contribution(3, 97, 0, 5, 40, 100).unwrap(), (100, 3), "last sliver below minimum is allowed");
    }

    #[test]
    fn vesting_schedule() {
        let v = |now| vested(1_000, 2_500, 10_000, 100, 1_000, now);
        assert_eq!(v(9_999), 0);
        assert_eq!(v(10_000), 250);
        assert_eq!(v(10_099), 250);
        assert_eq!(v(10_100), 250);
        assert_eq!(v(10_600), 625);
        assert_eq!(v(11_100), 1_000);
        assert_eq!(v(i64::MAX), 1_000);
        assert_eq!(vested(1_000, 10_000, 0, 0, 0, 0), 1_000);
        assert_eq!(vested(1_000, 0, 0, 50, 0, 49), 0);
        assert_eq!(vested(1_000, 0, 0, 50, 0, 50), 1_000);
        let mut last = 0;
        for t in (9_000..12_000).step_by(7) {
            let x = v(t);
            assert!(x >= last && x <= 1_000);
            last = x;
        }
    }

    /// Property test (deterministic LCG, no extra crates): for random rates and contribution sequences,
    /// Σ floor(aᵢ·r) ≤ floor(Σaᵢ·r) ≤ deposit, and every accepted contribution respects the limits.
    #[test]
    fn property_entitlements_never_exceed_deposit() {
        let mut seed = 0xC0FFEE_u64;
        let mut rnd = |m: u64| { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) % m.max(1) };
        for _ in 0..2_000 {
            let rate_num = 1 + rnd(1_000_000);
            let rate_den = 1 + rnd(1_000_000);
            let hard_cap = 1 + rnd(10_000_000_000);
            let min = 1 + rnd(hard_cap / 10 + 1);
            let max = (min + rnd(hard_cap)).min(hard_cap);
            if tokens_for(min, rate_num, rate_den).unwrap() == 0 {
                continue;
            }
            let deposit = tokens_for(hard_cap, rate_num, rate_den).unwrap();
            let mut wallets = [0u64; 5];
            let (mut raised, mut owed) = (0u64, 0u64);
            for _ in 0..40 {
                let w = rnd(5) as usize;
                let amt = 1 + rnd(max);
                if let Ok((r, total)) = check_contribution(amt, raised, wallets[w], min, max, hard_cap) {
                    assert!(r <= hard_cap && total <= max && r == raised + amt);
                    owed = owed - tokens_for(wallets[w], rate_num, rate_den).unwrap() + tokens_for(total, rate_num, rate_den).unwrap();
                    raised = r;
                    wallets[w] = total;
                }
            }
            let sum: u64 = wallets.iter().map(|&a| tokens_for(a, rate_num, rate_den).unwrap()).sum();
            assert_eq!(sum, owed, "incremental tracking equals the recomputed total");
            assert!(owed <= tokens_for(raised, rate_num, rate_den).unwrap());
            assert!(tokens_for(raised, rate_num, rate_den).unwrap() <= deposit);
        }
    }

    #[test]
    fn start_time_skew_limit() {
        let mut p = params();
        p.start_ts = 1_000;
        assert!(validate_params(&p, 1_000 + MAX_START_SKEW_SECONDS).is_ok());
        assert!(validate_params(&p, 1_000 + MAX_START_SKEW_SECONDS + 1).is_err());
    }
}
