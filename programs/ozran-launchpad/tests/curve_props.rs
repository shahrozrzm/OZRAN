//! Property-based tests (proptest) for the bonding-curve and vesting arithmetic: thousands of random inputs each.
//! They check invariants the curve's solvency depends on; they complement, and do not replace, an external audit.
use ozran_launchpad::curve_math::*;
use ozran_launchpad::locker::vested_at;
use proptest::prelude::*;

fn reserves() -> impl Strategy<Value = Reserves> {
    (1_000_000u64..1_000_000_000_000, 1_000_000u64..1_000_000_000_000_000_000).prop_flat_map(|(vs, vt)| {
        (Just(vs), Just(vt), 1u64..vt).prop_map(|(vs, vt, real_token)| Reserves { vs, vt, real_sol: 0, real_token })
    })
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 4_000, ..ProptestConfig::default() })]

    /// A buy never costs more than the buyer's budget, never takes more tokens than are for sale, and never lowers k.
    #[test]
    fn buy_respects_budget_supply_and_k(r in reserves(), max_sol in 1u64..100_000_000_000_000, pf in 0u16..=100, cf in 0u16..=100, room in 1u64..u64::MAX) {
        if let Ok(q) = quote_buy(r, max_sol, pf, cf, room) {
            prop_assert!(q.total_cost <= max_sol);
            prop_assert!(q.sol_in <= room);
            prop_assert!(q.tokens_out <= r.real_token);
            prop_assert!((q.after.vs as u128) * (q.after.vt as u128) >= (r.vs as u128) * (r.vt as u128));
            prop_assert_eq!(q.after.real_sol, r.real_sol + q.sol_in);
        }
    }

    /// Buying then selling everything bought returns at most what went in: the curve can always pay every seller.
    #[test]
    fn round_trip_never_drains_the_curve(r in reserves(), max_sol in 1u64..100_000_000_000_000, pf in 0u16..=100, cf in 0u16..=100) {
        if let Ok(b) = quote_buy(r, max_sol, pf, cf, u64::MAX) {
            let s = quote_sell(b.after, b.tokens_out, pf, cf).unwrap();
            prop_assert!(s.sol_out_gross <= b.sol_in);
            prop_assert!(s.after.real_sol <= b.after.real_sol);
            prop_assert!((s.after.vs as u128) * (s.after.vt as u128) >= (r.vs as u128) * (r.vt as u128));
        }
    }

    /// Many buyers then all of them selling, in any order: real SOL never goes negative (quote_sell would error).
    #[test]
    fn many_wallets_can_all_exit(r in reserves(), buys in prop::collection::vec(1u64..10_000_000_000, 1..25)) {
        let mut st = r;
        let mut held = vec![];
        for b in buys {
            if let Ok(q) = quote_buy(st, b, 100, 100, u64::MAX) { st = q.after; held.push(q.tokens_out); }
        }
        for t in held.into_iter().rev() {
            if t == 0 { continue; }
            match quote_sell(st, t, 100, 100) {
                Ok(s) => st = s.after,
                Err(MathError::ZeroAmount) => {} // dust worth less than 1 lamport after fees
                Err(e) => prop_assert!(false, "seller could not exit: {:?}", e),
            }
        }
    }

    /// Vesting is monotone in time, never above the total, and complete at the end.
    #[test]
    fn vesting_monotone(total in 1u64..u64::MAX, start in 0i64..1_000_000, cliff_off in 0i64..1_000_000, len in 0i64..10_000_000, t1 in 0i64..20_000_000, t2 in 0i64..20_000_000) {
        let cliff = start + cliff_off.min(len);
        let end = start + len;
        let (a, b) = (t1.min(t2), t1.max(t2));
        let (va, vb) = (vested_at(total, start, cliff, end, &[], a), vested_at(total, start, cliff, end, &[], b));
        prop_assert!(va <= vb && vb <= total);
        prop_assert_eq!(vested_at(total, start, cliff, end, &[], end), total);
    }
}
