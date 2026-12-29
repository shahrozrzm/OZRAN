//! Property-based tests (proptest) for the sale arithmetic: thousands of random inputs per property.
//! These check invariants the program's safety depends on; they complement, and do not replace, an external audit.
use ozran_launchpad::math::*;
use proptest::prelude::*;

proptest! {
    #![proptest_config(ProptestConfig { cases: 4_000, ..ProptestConfig::default() })]

    /// Σ floor(aᵢ·r) ≤ floor(hard_cap·r): the deposit always covers every contributor (no overdraw, any split).
    #[test]
    fn entitlements_never_exceed_deposit(rate_num in 1u64..1_000_000, rate_den in 1u64..1_000_000, parts in prop::collection::vec(1u64..1_000_000_000, 1..60)) {
        let hard_cap: u64 = parts.iter().sum();
        let deposit = tokens_for(hard_cap, rate_num, rate_den).unwrap();
        let owed: u128 = parts.iter().map(|a| tokens_for(*a, rate_num, rate_den).unwrap() as u128).sum();
        prop_assert!(owed <= deposit as u128);
    }

    /// tokens_for is monotone and never panics: either a value or an overflow error.
    #[test]
    fn tokens_for_monotone(a in any::<u64>(), b in any::<u64>(), n in 1u64..u64::MAX, d in 1u64..u64::MAX) {
        let (lo, hi) = if a <= b { (a, b) } else { (b, a) };
        if let (Ok(x), Ok(y)) = (tokens_for(lo, n, d), tokens_for(hi, n, d)) { prop_assert!(x <= y); }
    }

    /// Vesting never decreases over time, never exceeds the entitlement, starts at 0 before finalisation,
    /// gives at least the TGE share after it, and reaches the full entitlement at the end of the schedule.
    #[test]
    fn vesting_monotone_and_bounded(ent in any::<u64>(), tge in 0u16..=10_000, fin in 0i64..2_000_000_000, cliff in 0i64..MAX_VESTING_SECONDS, vest in 0i64..MAX_VESTING_SECONDS, t1 in -1_000_000i64..300_000_000, dt in 0i64..300_000_000) {
        let t1 = fin.saturating_add(t1);
        let a = vested(ent, tge, fin, cliff, vest, t1);
        let b = vested(ent, tge, fin, cliff, vest, t1.saturating_add(dt));
        prop_assert!(a <= b);
        prop_assert!(b <= ent);
        prop_assert_eq!(vested(ent, tge, fin, cliff, vest, fin - 1), 0);
        let tge_amt = (ent as u128 * tge as u128 / 10_000) as u64;
        prop_assert!(vested(ent, tge, fin, cliff, vest, fin) >= tge_amt);
        prop_assert_eq!(vested(ent, tge, fin, cliff, vest, fin + cliff + vest), ent);
    }

    /// Accepted contributions never push the sale past the hard cap or a wallet past its limit, whatever the order.
    #[test]
    fn contributions_respect_caps(hard_cap in 1u64..1_000_000_000_000, min_c in 1u64..1_000_000, max_w_frac in 1u64..=100, amounts in prop::collection::vec((0usize..5, 0u64..2_000_000_000), 1..200)) {
        let max_w = (hard_cap / 100 * max_w_frac).max(min_c).min(hard_cap);
        prop_assume!(min_c <= max_w);
        let mut raised = 0u64;
        let mut wallets = [0u64; 5];
        for (w, amt) in amounts {
            if let Ok((r, nw)) = check_contribution(amt, raised, wallets[w], min_c, max_w, hard_cap) {
                prop_assert_eq!(r, raised + amt);
                raised = r; wallets[w] = nw;
            }
            prop_assert!(raised <= hard_cap);
            prop_assert!(wallets.iter().all(|x| *x <= max_w));
            prop_assert_eq!(wallets.iter().sum::<u64>(), raised);
        }
    }
}
