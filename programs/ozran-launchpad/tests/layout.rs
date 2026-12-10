//! Prints byte fixtures that the TypeScript client test (tests/unit/launchpad-program.test.ts) checks against,
//! so the app's encoder/decoder can never drift from the program's real layout.
use anchor_lang::{AccountSerialize, InstructionData, Discriminator};
use ozran_launchpad::state::{Contribution, Sale};
use ozran_launchpad::{instruction as ix, InitSaleArgs};
use solana_sdk::pubkey::Pubkey;

fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }
fn k(n: u8) -> Pubkey { Pubkey::new_from_array([n; 32]) }

#[test]
fn print_layout_fixtures() {
    let sale = Sale {
        creator: k(1), sale_id: 42, token_mint: k(2), quote_mint: k(3), treasury: k(4),
        rate_num: 1_000, rate_den: 3, soft_cap: 5_000_000_000, hard_cap: 20_000_000_000, min_contribution: 100_000_000,
        max_per_wallet: 2_000_000_000, start_ts: 1_800_000_000, end_ts: 1_800_086_400, tge_bps: 2_500, cliff_seconds: 86_400,
        vesting_seconds: 2_592_000, tokens_deposited: 6_666_666_666_666, total_raised: 7_000_000_000, contributors: 9,
        finalized: true, finalized_ts: 1_800_090_000, cancelled: false, deposit_reclaimed: false, bump: 254, token_vault_bump: 253, quote_vault_bump: 252,
        guardian: k(7), paused: true, total_entitled: 2_333_333_333_333, total_claimed: 1_000, total_refunded: 0,
    };
    let mut buf = Vec::new();
    sale.try_serialize(&mut buf).unwrap();
    println!("SALE={}", hex(&buf));

    let c = Contribution { sale: k(5), contributor: k(6), amount: 1_500_000_000, claimed: 123, refunded: true, bump: 251 };
    let mut buf = Vec::new();
    c.try_serialize(&mut buf).unwrap();
    println!("CONTRIBUTION={}", hex(&buf));

    let args = InitSaleArgs {
        sale_id: 42, rate_num: 1_000, rate_den: 3, soft_cap: 5_000_000_000, hard_cap: 20_000_000_000, min_contribution: 100_000_000,
        max_per_wallet: 2_000_000_000, start_ts: 1_800_000_000, end_ts: 1_800_086_400, tge_bps: 2_500, cliff_seconds: 86_400, vesting_seconds: 2_592_000,
        guardian: Some(k(7)),
    };
    println!("INIT={}", hex(&ix::InitializeSale { args }.data()));
    println!("CONTRIBUTE={}", hex(&ix::Contribute { amount: 1_500_000_000 }.data()));
    println!("SALE_DISC={}", hex(Sale::DISCRIMINATOR));
    println!("SET_PAUSED={}", hex(&ix::SetPaused { paused: true }.data()));
    println!("RENOUNCE_GUARDIAN={}", hex(&ix::RenounceGuardian {}.data()));
    println!("SWEEP={}", hex(&ix::Sweep {}.data()));
    println!("CLOSE_CONTRIBUTION={}", hex(&ix::CloseContribution {}.data()));
}
