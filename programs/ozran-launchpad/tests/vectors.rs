//! Cross-language vectors: the TypeScript client (src/lib/launchpad/curve.ts) must produce and read exactly these bytes
//! and numbers. Run with `WRITE_VECTORS=1` to regenerate tests/vectors/curve.json after a deliberate change; without it
//! the test fails if the committed file no longer matches what the program computes.
use anchor_lang::{AccountSerialize, Event, InstructionData};
use ozran_launchpad::curve_math::{self as cm, Reserves};
use ozran_launchpad::{instruction as ix, CreateCurveArgs, CreateLockArgs, Curve, CurveStatus, LockCategory, LpMode, TokenLock};
use ozran_launchpad::{CurveMigrated, LockCreated, Traded};
use serde_json::{json, Value};
use solana_sdk::pubkey::Pubkey;

fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }
fn key(n: u8) -> Pubkey { Pubkey::new_from_array([n; 32]) }
fn res(r: Reserves) -> Value { json!([r.vs.to_string(), r.vt.to_string(), r.real_sol.to_string(), r.real_token.to_string()]) }

fn build() -> Value {
    let r0 = Reserves { vs: 30_000_000_000, vt: 1_073_000_000_000_000, real_sol: 0, real_token: 793_100_000_000_000 };
    let mut quotes = vec![];
    let mut r = r0;
    let mut step = 1_000_000_007u64;
    for i in 0..40u64 {
        let (pf, cf) = ((i % 3) as u16 * 50, (i % 2) as u16 * 100);
        let room = 85_000_000_000u64.saturating_sub(r.real_sol);
        let b = cm::quote_buy(r, step, pf, cf, room);
        match b {
            Ok(q) => {
                quotes.push(json!({"op": "buy", "r": res(r), "amount": step.to_string(), "pf": pf, "cf": cf, "room": room.to_string(),
                    "out": [q.sol_in.to_string(), q.tokens_out.to_string(), q.platform_fee.to_string(), q.creator_fee.to_string(), q.total_cost.to_string(), q.capped], "after": res(q.after)}));
                r = q.after;
                if i % 3 == 2 {
                    let t = q.tokens_out / 2 + i;
                    if let Ok(s) = cm::quote_sell(r, t, pf, cf) {
                        quotes.push(json!({"op": "sell", "r": res(r), "amount": t.to_string(), "pf": pf, "cf": cf,
                            "out": [s.sol_out_gross.to_string(), s.platform_fee.to_string(), s.creator_fee.to_string(), s.sol_out_net.to_string()], "after": res(s.after)}));
                        r = s.after;
                    }
                }
            }
            Err(e) => quotes.push(json!({"op": "buy", "r": res(r), "amount": step.to_string(), "pf": pf, "cf": cf, "room": room.to_string(), "err": format!("{e:?}")})),
        }
        step = step.wrapping_mul(7) % 3_000_000_000 + 3;
    }
    // A buy larger than the distance to the threshold is cut at the threshold; then nothing more can be bought.
    for amount in [500_000_000_000u64, 1] {
        let room = 85_000_000_000u64.saturating_sub(r.real_sol);
        match cm::quote_buy(r, amount, 100, 100, room) {
            Ok(q) => {
                quotes.push(json!({"op": "buy", "r": res(r), "amount": amount.to_string(), "pf": 100, "cf": 100, "room": room.to_string(),
                    "out": [q.sol_in.to_string(), q.tokens_out.to_string(), q.platform_fee.to_string(), q.creator_fee.to_string(), q.total_cost.to_string(), q.capped], "after": res(q.after)}));
                r = q.after;
            }
            Err(e) => quotes.push(json!({"op": "buy", "r": res(r), "amount": amount.to_string(), "pf": 100, "cf": 100, "room": room.to_string(), "err": format!("{e:?}")})),
        }
    }
    let required = [(30_000_000_000u64, 1_073_000_000_000_000u64, 85_000_000_000u64, 250_000_000u64), (5_000_000_000, 400_000_000_000_000, 2_000_000_000, 250_000_000), (1, 10, 3_000_000_000, 200_000_000)]
        .iter()
        .map(|&(a, b, g, rr)| json!([a.to_string(), b.to_string(), g.to_string(), rr.to_string(), cm::required_migration_tokens(a, b, g, rr).map(|v| v.to_string()).unwrap_or_else(|e| format!("{e:?}"))]))
        .collect::<Vec<_>>();

    let args = CreateCurveArgs {
        virtual_sol: 30_000_000_000, virtual_token: 1_073_000_000_000_000, curve_supply: 100_000_000_000_000, migration_tokens: 9_000_000_000_000,
        graduation_sol: 2_000_000_000, migration_reserve: 250_000_000, platform_fee_bps: 100, creator_fee_bps: 50, max_buy_sol: 1_000_000_000,
        max_sell_tokens: 0, max_wallet_tokens: 30_000_000_000_000, start_ts: 1_800_000_000, protection_seconds: 600, protection_max_buy_sol: 300_000_000,
        protection_no_sell: true, protection_one_buy_per_slot: false, lp_mode: LpMode::Lock, lp_lock_seconds: 86_400,
    };
    let create_data = ix::CreateCurve { args: args.clone() }.data();
    let buy_data = ix::CurveBuy { max_sol: 123_456_789, min_tokens_out: 987_654_321 }.data();
    let sell_data = ix::CurveSell { tokens_in: 5, min_sol_out: u64::MAX }.data();
    let lock_args = CreateLockArgs { lock_id: 7, category: LockCategory::Team, beneficiary: key(9), total: 1000, start_ts: 0, cliff_ts: 0, end_ts: 0, tranches: vec![(10, 300), (20, 700)] };
    let lock_data = ix::CreateLock { args: lock_args }.data();

    let curve = Curve {
        creator: key(1), mint: key(2), platform_treasury: key(3), cpmm_program: key(4), amm_config: key(5), virtual_sol: 11, virtual_token: 12, vs: 13, vt: 14,
        real_sol: 15, real_token: 16, curve_supply: 17, migration_tokens: 18, graduation_sol: 19, migration_reserve: 20, platform_fee_bps: 21, creator_fee_bps: 22,
        max_buy_sol: 23, max_sell_tokens: 24, max_wallet_tokens: 25, start_ts: -26, protection_end_ts: 27, protection_max_buy_sol: 28, protection_no_sell: true,
        protection_one_buy_per_slot: false, lp_mode: LpMode::Lock, lp_lock_seconds: 29, status: CurveStatus::Migrated, created_ts: 30, graduated_ts: 31, migrated_ts: 32,
        pool: key(6), lp_mint: key(7), lp_amount: 33, lp_unlock_ts: 34, lp_withdrawn: true, pool_sol: 35, pool_tokens: 36, burned_tokens: 37, buys: 38, sells: 39,
        volume_sol: u64::MAX, bump: 254, sol_vault_bump: 253, token_vault_bump: 252,
    };
    let mut curve_bytes = vec![];
    curve.try_serialize(&mut curve_bytes).unwrap();
    let mut lock = TokenLock {
        funder: key(1), beneficiary: key(2), mint: key(3), lock_id: 4, category: LockCategory::Investor, total: 1000, claimed: 100, start_ts: 5, cliff_ts: 6,
        end_ts: 7, tranche_count: 2, tranche_ts: [0; 8], tranche_amount: [0; 8], created_ts: 8, bump: 9, vault_bump: 10,
    };
    lock.tranche_ts[0] = 100;
    lock.tranche_ts[1] = 200;
    lock.tranche_amount[0] = 400;
    lock.tranche_amount[1] = 600;
    let mut lock_bytes = vec![];
    lock.try_serialize(&mut lock_bytes).unwrap();

    let traded = Traded { curve: key(1), trader: key(2), is_buy: true, sol_amount: 3, token_amount: 4, platform_fee: 5, creator_fee: 6, vs: 7, vt: 8, real_sol: 9, real_token: 10, ts: 11 };
    let migrated = CurveMigrated { curve: key(1), pool: key(2), lp_mint: key(3), lp_amount: 4, lp_burned: true, lp_unlock_ts: 0, pool_sol: 5, pool_tokens: 6, burned_tokens: 7, reserve_returned: 8, ts: 9 };
    let lock_ev = LockCreated { lock: key(1), funder: key(2), beneficiary: key(3), mint: key(4), category: LockCategory::Liquidity, total: 5, start_ts: 6, cliff_ts: 7, end_ts: 8, tranche_count: 0 };

    json!({
        "quotes": quotes, "required": required,
        "createCurveData": hex(&create_data), "buyData": hex(&buy_data), "sellData": hex(&sell_data), "createLockData": hex(&lock_data),
        "curveAccount": hex(&curve_bytes), "lockAccount": hex(&lock_bytes),
        "events": { "traded": hex(&traded.data()), "migrated": hex(&migrated.data()), "lockCreated": hex(&lock_ev.data()) },
    })
}

#[test]
fn typescript_vectors_match() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/vectors/curve.json");
    let v = build();
    let text = serde_json::to_string_pretty(&v).unwrap() + "\n";
    if std::env::var("WRITE_VECTORS").is_ok() {
        std::fs::write(&path, &text).unwrap();
        return;
    }
    let committed = std::fs::read_to_string(&path).expect("tests/vectors/curve.json missing: run with WRITE_VECTORS=1");
    assert_eq!(committed, text, "vectors changed: regenerate with WRITE_VECTORS=1 and re-run the TypeScript tests");
}
