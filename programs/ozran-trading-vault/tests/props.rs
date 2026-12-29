//! Property-based tests (proptest) for the vault's limit and fee arithmetic.
//! They complement, and do not replace, an external audit.
use ozran_trading_vault::math::*;
use ozran_trading_vault::state::*;
use proptest::prelude::*;

const NOW: i64 = 1_800_000_000;

fn policy(max_buy: u64, cap: u64) -> Policy {
    Policy { max_buy, daily_buy_cap: cap, daily_sell_count: 5, expires_at: NOW + 86_400, allow_sells: true, sell_floor_bps: 0, mint_rules: 0 }
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 4_000, ..ProptestConfig::default() })]

    /// Any sequence of accepted buys in one day stays within both the per-trade and the daily cap.
    #[test]
    fn buys_never_exceed_caps(max_buy in 1u64..=MAX_DAILY_BUY_LAMPORTS, cap_extra in 0u64..=MAX_DAILY_BUY_LAMPORTS, amounts in prop::collection::vec(any::<u64>(), 1..300)) {
        let cap = (max_buy.saturating_add(cap_extra)).min(MAX_DAILY_BUY_LAMPORTS).max(max_buy);
        let p = policy(max_buy, cap);
        let mut today = 0u64;
        for a in amounts {
            match check_buy(a, today, &p) {
                Ok(t) => { prop_assert!(a > 0 && a <= max_buy); prop_assert_eq!(t, today + a); today = t; }
                Err(_) => {}
            }
            prop_assert!(today <= cap);
        }
    }

    /// The day window only moves forward, or resets if the clock went backwards; a reset happens at most once per 24 h.
    #[test]
    fn day_window(start in 0i64..2_000_000_000, dt in -100_000i64..400_000) {
        let now = start + dt;
        let (s, reset) = roll_day(start, now);
        if dt >= 0 && dt < DAY_SECONDS { prop_assert!(!reset); prop_assert_eq!(s, start); } else { prop_assert!(reset); prop_assert_eq!(s, now); }
    }

    /// The fee never exceeds the stated rate and is rounded down; at the maximum rate it is at most 1%.
    #[test]
    fn fee_bounded(amount in any::<u64>(), bps in 0u16..=MAX_FEE_BPS) {
        let f = fee_of(amount, bps);
        prop_assert!((f as u128) * 10_000 <= (amount as u128) * (bps as u128));
        prop_assert!(f <= amount / 100);
    }

    /// A sell never takes more than the vault holds or more than the position, and a partial sell never closes more than it sells.
    #[test]
    fn sell_bounded(pos in 1u64..u64::MAX, bps in 1u16..=10_000, bal in any::<u64>()) {
        if let Ok((amount_in, reduce)) = sell_amount(pos, bps, bal) {
            prop_assert!(amount_in <= bal);
            prop_assert!(amount_in <= pos);
            prop_assert!(reduce <= pos);
            if bps < 10_000 { prop_assert_eq!(reduce, amount_in); } else { prop_assert_eq!(reduce, pos); }
        }
        prop_assert!(sell_amount(pos, 0, bal).is_err());
        prop_assert!(sell_amount(pos, 10_001, bal).is_err());
    }

    /// pro_rata never exceeds the cost and adds up: the cost of the parts is at most the whole cost.
    #[test]
    fn pro_rata_bounded(cost in any::<u64>(), whole in 1u64..u64::MAX, split in 0.0f64..1.0) {
        let part = ((whole as f64) * split) as u64;
        let part = part.min(whole);
        let a = pro_rata(cost, part, whole).unwrap();
        let b = pro_rata(cost, whole - part, whole).unwrap();
        prop_assert!(a <= cost);
        prop_assert!((a as u128) + (b as u128) <= cost as u128);
        if whole < u64::MAX { prop_assert!(pro_rata(cost, whole + 1, whole).is_err()); }
        prop_assert!(pro_rata(cost, 0, 0).is_err());
    }

    /// The exit floor saturates instead of overflowing, and the sell floor never exceeds the cost.
    #[test]
    fn floors(cost in any::<u64>(), fbps in 0u16..=10_000, ebps in 0u32..=MAX_EXIT_FLOOR_BPS) {
        prop_assert!(floor_out(cost, fbps) <= cost);
        let e = exit_floor(cost, ebps);
        prop_assert_eq!(e as u128, ((cost as u128) * (ebps as u128) / 10_000).min(u64::MAX as u128));
    }

    /// A signal is fresh only within the allowed age either side of now.
    #[test]
    fn freshness(sig in any::<i64>()) {
        let fresh = is_fresh(sig, NOW);
        let d = (NOW as i128 - sig as i128).abs();
        prop_assert_eq!(fresh, d <= MAX_SIGNAL_AGE_SECONDS as i128);
    }
}
