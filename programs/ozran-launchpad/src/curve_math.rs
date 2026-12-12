//! Bonding-curve pricing: a constant-product curve over virtual reserves (x · y = k).
//!
//! * `vs` (virtual SOL reserves) and `vt` (virtual token reserves) start at the creator's chosen values; their ratio
//!   is the initial price, and every trade keeps `vs · vt` from decreasing (rounding always favours the curve).
//! * `real_sol` is the SOL actually held for the curve; `real_token` is how many tokens are still for sale.
//! * Buying with `sol` SOL gives `floor(vt · sol / (vs + sol))` tokens; selling `t` tokens gives `floor(vs · t / (vt + t))` SOL.
//! * Fees are charged on top of the SOL that enters the curve (buy) and taken from the SOL that leaves it (sell).
//!
//! Pure functions on integers (u128 intermediates, checked arithmetic): every one is unit- and property-tested
//! (tests/props.rs, tests/curve.rs) and mirrored byte for byte in src/lib/launchpad/curve.ts.

pub const BPS: u128 = 10_000;
/// Each fee (platform, creator) is capped at 1 %.
pub const MAX_FEE_BPS: u16 = 100;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Reserves {
    pub vs: u64,
    pub vt: u64,
    pub real_sol: u64,
    pub real_token: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BuyQuote {
    /// SOL that enters the curve.
    pub sol_in: u64,
    pub tokens_out: u64,
    pub platform_fee: u64,
    pub creator_fee: u64,
    /// sol_in + both fees: what the buyer pays. Never more than the buyer's `max_sol`.
    pub total_cost: u64,
    /// True when the buy was cut short because the curve ran out of tokens.
    pub capped: bool,
    pub after: Reserves,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SellQuote {
    /// SOL that leaves the curve (before fees).
    pub sol_out_gross: u64,
    pub platform_fee: u64,
    pub creator_fee: u64,
    /// What the seller receives.
    pub sol_out_net: u64,
    pub after: Reserves,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MathError {
    Overflow,
    ZeroAmount,
    SoldOut,
    Insufficient,
}

fn u64_of(v: u128) -> Result<u64, MathError> {
    u64::try_from(v).map_err(|_| MathError::Overflow)
}

pub fn fee(amount: u64, bps: u16) -> Result<u64, MathError> {
    u64_of((amount as u128) * (bps as u128) / BPS)
}

/// Tokens for `sol` SOL entering the curve (no cap, no fees).
pub fn tokens_for_sol(vs: u64, vt: u64, sol: u64) -> Result<u64, MathError> {
    let den = (vs as u128).checked_add(sol as u128).ok_or(MathError::Overflow)?;
    if den == 0 {
        return Err(MathError::Overflow);
    }
    u64_of((vt as u128) * (sol as u128) / den)
}

/// SOL that must enter the curve to take exactly `tokens` out (rounded up, so the curve never loses).
pub fn sol_for_tokens(vs: u64, vt: u64, tokens: u64) -> Result<u64, MathError> {
    if tokens >= vt {
        return Err(MathError::SoldOut);
    }
    let num = (vs as u128) * (tokens as u128);
    let den = (vt - tokens) as u128;
    u64_of(num.div_ceil(den))
}

/// SOL out (before fees) for `tokens` sold into the curve.
pub fn sol_for_sell(vs: u64, vt: u64, tokens: u64) -> Result<u64, MathError> {
    let den = (vt as u128).checked_add(tokens as u128).ok_or(MathError::Overflow)?;
    u64_of((vs as u128) * (tokens as u128) / den)
}

/// Buy with a total budget of `max_sol` (fees included). At most `sol_room` SOL may enter the curve (the distance to the
/// graduation threshold), so a curve always graduates at exactly its threshold and the pool's opening price is known
/// in advance.
pub fn quote_buy(r: Reserves, max_sol: u64, platform_bps: u16, creator_bps: u16, sol_room: u64) -> Result<BuyQuote, MathError> {
    if max_sol == 0 {
        return Err(MathError::ZeroAmount);
    }
    if r.real_token == 0 {
        return Err(MathError::SoldOut);
    }
    let fee_bps = platform_bps as u128 + creator_bps as u128;
    // Largest SOL into the curve such that sol + fees(sol) <= max_sol.
    let mut budget = u64_of((max_sol as u128) * BPS / (BPS + fee_bps))?;
    let mut capped = false;
    if budget > sol_room {
        budget = sol_room;
        capped = true;
    }
    let mut tokens = tokens_for_sol(r.vs, r.vt, budget)?;
    let mut sol_in = budget;
    if tokens >= r.real_token {
        tokens = r.real_token;
        sol_in = sol_for_tokens(r.vs, r.vt, tokens)?.min(budget);
        capped = true;
    }
    if tokens == 0 || sol_in == 0 {
        return Err(MathError::ZeroAmount);
    }
    let platform_fee = fee(sol_in, platform_bps)?;
    let creator_fee = fee(sol_in, creator_bps)?;
    let total_cost = sol_in.checked_add(platform_fee).and_then(|v| v.checked_add(creator_fee)).ok_or(MathError::Overflow)?;
    if total_cost > max_sol {
        return Err(MathError::Overflow);
    }
    let after = Reserves {
        vs: r.vs.checked_add(sol_in).ok_or(MathError::Overflow)?,
        vt: r.vt.checked_sub(tokens).ok_or(MathError::Overflow)?,
        real_sol: r.real_sol.checked_add(sol_in).ok_or(MathError::Overflow)?,
        real_token: r.real_token - tokens,
    };
    Ok(BuyQuote { sol_in, tokens_out: tokens, platform_fee, creator_fee, total_cost, capped, after })
}

pub fn quote_sell(r: Reserves, tokens: u64, platform_bps: u16, creator_bps: u16) -> Result<SellQuote, MathError> {
    if tokens == 0 {
        return Err(MathError::ZeroAmount);
    }
    let gross = sol_for_sell(r.vs, r.vt, tokens)?;
    if gross > r.real_sol {
        return Err(MathError::Insufficient);
    }
    let platform_fee = fee(gross, platform_bps)?;
    let creator_fee = fee(gross, creator_bps)?;
    let net = gross.checked_sub(platform_fee).and_then(|v| v.checked_sub(creator_fee)).ok_or(MathError::Overflow)?;
    if net == 0 {
        return Err(MathError::ZeroAmount);
    }
    let after = Reserves {
        vs: r.vs - gross,
        vt: r.vt.checked_add(tokens).ok_or(MathError::Overflow)?,
        real_sol: r.real_sol - gross,
        real_token: r.real_token.checked_add(tokens).ok_or(MathError::Overflow)?,
    };
    Ok(SellQuote { sol_out_gross: gross, platform_fee, creator_fee, sol_out_net: net, after })
}

/// Price in lamports per whole token × 1e9 (fixed point), for events and display: vs / vt scaled.
pub fn price_scaled(vs: u64, vt: u64, decimals: u8) -> u128 {
    if vt == 0 {
        return 0;
    }
    (vs as u128) * 10u128.pow(decimals as u32) * 1_000_000_000 / (vt as u128)
}

/// Tokens to pair with `pool_sol` so the pool opens at the curve's final price (vs / vt), rounded down.
pub fn migration_tokens_for(vs: u64, vt: u64, pool_sol: u64) -> Result<u64, MathError> {
    if vs == 0 {
        return Err(MathError::Overflow);
    }
    u64_of((pool_sol as u128) * (vt as u128) / (vs as u128))
}

/// Tokens the pool gets at migration: `pool_sol` paired at the curve's final price (vs / vt).
pub fn pool_tokens(vs: u64, vt: u64, real_sol: u64, reserve: u64) -> Result<u64, MathError> {
    let pool_sol = real_sol.checked_sub(reserve).ok_or(MathError::Insufficient)?;
    migration_tokens_for(vs, vt, pool_sol)
}

/// The fewest migration tokens a creator must deposit so the pool can open at the curve's final price.
///
/// A curve graduates with exactly `graduation_sol` real SOL, so vs = V_S + G. Trades round in the curve's favour,
/// which can only leave vt slightly above k / vs; 1 % is added on top to cover that. Unused tokens are burned at migration.
pub fn required_migration_tokens(v_s: u64, v_t: u64, graduation_sol: u64, reserve: u64) -> Result<u64, MathError> {
    if graduation_sol <= reserve {
        return Err(MathError::Insufficient);
    }
    let vs = (v_s as u128) + (graduation_sol as u128);
    let k = (v_s as u128) * (v_t as u128);
    let vt = k.div_ceil(vs);
    let f = ((graduation_sol - reserve) as u128) * vt / vs;
    u64_of(f + f / 100 + 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOM: u64 = u64::MAX;
    const R: Reserves = Reserves { vs: 30_000_000_000, vt: 1_073_000_000_000_000, real_sol: 0, real_token: 793_100_000_000_000 };

    #[test]
    fn buy_then_sell_never_profits() {
        let b = quote_buy(R, 1_000_000_000, 100, 50, ROOM).unwrap();
        let s = quote_sell(b.after, b.tokens_out, 100, 50).unwrap();
        assert!(s.sol_out_net < b.total_cost);
        assert!(s.sol_out_gross <= b.sol_in);
    }

    #[test]
    fn budget_is_respected_with_fees() {
        for max in [1u64, 999, 10_101, 1_000_000_007, 85_000_000_000] {
            if let Ok(q) = quote_buy(R, max, 100, 100, ROOM) {
                assert!(q.total_cost <= max, "max {max} cost {}", q.total_cost);
            }
        }
    }

    #[test]
    fn caps_at_remaining_tokens() {
        let r = Reserves { real_token: 1_000, ..R };
        let q = quote_buy(r, 1_000_000_000_000, 0, 0, ROOM).unwrap();
        assert!(q.capped);
        assert_eq!(q.tokens_out, 1_000);
        assert_eq!(q.after.real_token, 0);
        assert!(q.sol_in < 1_000_000_000_000);
    }

    #[test]
    fn k_never_decreases() {
        let k0 = R.vs as u128 * R.vt as u128;
        let b = quote_buy(R, 5_000_000_000, 0, 0, ROOM).unwrap();
        let k1 = b.after.vs as u128 * b.after.vt as u128;
        assert!(k1 >= k0);
        let s = quote_sell(b.after, b.tokens_out / 3, 0, 0).unwrap();
        assert!(s.after.vs as u128 * s.after.vt as u128 >= k0);
    }

    #[test]
    fn rejects_zero_and_selling_more_sol_than_held() {
        assert_eq!(quote_buy(R, 0, 0, 0, ROOM), Err(MathError::ZeroAmount));
        assert_eq!(quote_sell(R, 0, 0, 0), Err(MathError::ZeroAmount));
        // Nothing bought yet: there is no real SOL to pay a seller.
        assert_eq!(quote_sell(R, 1_000_000, 0, 0), Err(MathError::Insufficient));
    }

    #[test]
    fn graduation_lands_exactly_on_threshold_and_deposit_covers_the_pool() {
        let (v_s, v_t, supply, g, res) = (30_000_000_000u64, 1_073_000_000_000_000u64, 793_100_000_000_000u64, 85_000_000_000u64, 250_000_000u64);
        let need = required_migration_tokens(v_s, v_t, g, res).unwrap();
        let mut r = Reserves { vs: v_s, vt: v_t, real_sol: 0, real_token: supply };
        let mut step = 1_000_000_007u64;
        let mut n = 0;
        // Uneven buys with a sell every few steps, until the threshold is hit.
        while r.real_sol < g {
            let q = quote_buy(r, step, 100, 100, g - r.real_sol).unwrap();
            r = q.after;
            n += 1;
            if n % 4 == 0 && r.real_sol < g {
                r = quote_sell(r, q.tokens_out / 2, 100, 100).unwrap().after;
            }
            step = step.wrapping_mul(3) % 9_000_000_000 + 1;
        }
        assert_eq!(r.real_sol, g);
        assert_eq!(r.vs, v_s + g);
        assert!(pool_tokens(r.vs, r.vt, r.real_sol, res).unwrap() <= need);
    }

    #[test]
    fn migration_tokens_match_price() {
        let t = migration_tokens_for(60_000_000_000, 500_000_000_000_000, 30_000_000_000).unwrap();
        assert_eq!(t, 250_000_000_000_000);
    }
}
