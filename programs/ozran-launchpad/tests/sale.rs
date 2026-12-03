//! End-to-end tests of the sale program against the real SPL Token and Associated Token programs
//! (solana-program-test). The launchpad program itself runs natively on the host, so these tests need
//! no Solana toolchain; the same instructions are what a wallet signs on devnet.
#![allow(deprecated)] // solana_sdk::system_instruction re-export

use anchor_lang::{solana_program::program_pack::Pack, AccountDeserialize, InstructionData, ToAccountMetas};
use anchor_spl::associated_token::{get_associated_token_address, spl_associated_token_account};
use anchor_spl::token::spl_token;
use ozran_launchpad::state::{Contribution, Sale, CONTRIBUTION_SEED, QUOTE_VAULT_SEED, SALE_SEED, TOKEN_VAULT_SEED};
use ozran_launchpad::errors::LaunchpadError as E;
use ozran_launchpad::{accounts as acc, instruction as ix, InitSaleArgs, ID};
use solana_sdk::{instruction::InstructionError, transaction::TransactionError};
use solana_program_test::{processor, BanksClientError, ProgramTest, ProgramTestBanksClientExt, ProgramTestContext};
use solana_sdk::{
    account_info::AccountInfo, clock::Clock, entrypoint::ProgramResult, instruction::Instruction, pubkey::Pubkey,
    signature::Keypair, signer::Signer, system_instruction, transaction::Transaction,
};

fn entry<'a, 'b, 'c>(program_id: &'a Pubkey, accounts: &'b [AccountInfo<'c>], data: &[u8]) -> ProgramResult {
    // Anchor's entrypoint wants one lifetime for the slice and its items. The slice outlives the call, so this is sound here.
    let accounts: &'c [AccountInfo<'c>] = unsafe { std::mem::transmute(accounts) };
    ozran_launchpad::entry(program_id, accounts, data)
}

/// Custom error code returned by a failed transaction, if any.
fn code(r: Result<(), BanksClientError>) -> Option<u32> {
    match r {
        Err(BanksClientError::TransactionError(TransactionError::InstructionError(_, InstructionError::Custom(c)))) => Some(c),
        Err(BanksClientError::SimulationError { err: TransactionError::InstructionError(_, InstructionError::Custom(c)), .. }) => Some(c),
        _ => None,
    }
}
fn ours(e: E) -> Option<u32> { Some(u32::from(e)) }
/// Anchor framework error codes used below.
const CONSTRAINT_SEEDS: u32 = 2006;
const CONSTRAINT_TOKEN_OWNER: u32 = 2015;

const T0: i64 = 1_800_000_000;
const DECIMALS: u8 = 6;

struct Env {
    creator: Keypair,
    sale_mint: Pubkey,
    quote_mint: Pubkey,
    quote_auth: Keypair,
    treasury: Pubkey,
}

async fn set_time(ctx: &mut ProgramTestContext, t: i64) {
    let mut c: Clock = ctx.banks_client.get_sysvar().await.unwrap();
    c.unix_timestamp = t;
    ctx.set_sysvar(&c);
}

async fn send(ctx: &mut ProgramTestContext, ixs: &[Instruction], signers: &[&Keypair]) -> Result<(), BanksClientError> {
    let bh = ctx.banks_client.get_new_latest_blockhash(&ctx.last_blockhash).await.unwrap();
    ctx.last_blockhash = bh;
    let mut all: Vec<&Keypair> = vec![&ctx.payer];
    all.extend_from_slice(signers);
    let tx = Transaction::new_signed_with_payer(ixs, Some(&ctx.payer.pubkey()), &all, bh);
    ctx.banks_client.process_transaction(tx).await
}

async fn create_mint(ctx: &mut ProgramTestContext, authority: &Pubkey, freeze: Option<&Pubkey>) -> Pubkey {
    let mint = Keypair::new();
    let rent = ctx.banks_client.get_rent().await.unwrap().minimum_balance(spl_token::state::Mint::LEN);
    let ixs = [
        system_instruction::create_account(&ctx.payer.pubkey(), &mint.pubkey(), rent, spl_token::state::Mint::LEN as u64, &spl_token::ID),
        spl_token::instruction::initialize_mint2(&spl_token::ID, &mint.pubkey(), authority, freeze, DECIMALS).unwrap(),
    ];
    send(ctx, &ixs, &[&mint]).await.unwrap();
    mint.pubkey()
}

async fn ata(ctx: &mut ProgramTestContext, owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    let ix = spl_associated_token_account::instruction::create_associated_token_account_idempotent(&ctx.payer.pubkey(), owner, mint, &spl_token::ID);
    send(ctx, &[ix], &[]).await.unwrap();
    get_associated_token_address(owner, mint)
}

async fn mint_to(ctx: &mut ProgramTestContext, mint: &Pubkey, auth: &Keypair, owner: &Pubkey, amount: u64) -> Pubkey {
    let a = ata(ctx, owner, mint).await;
    let ix = spl_token::instruction::mint_to(&spl_token::ID, mint, &a, &auth.pubkey(), &[], amount).unwrap();
    send(ctx, &[ix], &[auth]).await.unwrap();
    a
}

async fn balance(ctx: &mut ProgramTestContext, account: &Pubkey) -> u64 {
    match ctx.banks_client.get_account(*account).await.unwrap() {
        Some(a) => spl_token::state::Account::unpack(&a.data).unwrap().amount,
        None => 0,
    }
}

async fn fetch<T: AccountDeserialize>(ctx: &mut ProgramTestContext, key: &Pubkey) -> T {
    let a = ctx.banks_client.get_account(*key).await.unwrap().unwrap();
    T::try_deserialize(&mut a.data.as_slice()).unwrap()
}

fn sale_pda(creator: &Pubkey, id: u64) -> Pubkey {
    Pubkey::find_program_address(&[SALE_SEED, creator.as_ref(), &id.to_le_bytes()], &ID).0
}
fn vaults(sale: &Pubkey) -> (Pubkey, Pubkey) {
    (
        Pubkey::find_program_address(&[TOKEN_VAULT_SEED, sale.as_ref()], &ID).0,
        Pubkey::find_program_address(&[QUOTE_VAULT_SEED, sale.as_ref()], &ID).0,
    )
}
fn contribution_pda(sale: &Pubkey, who: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[CONTRIBUTION_SEED, sale.as_ref(), who.as_ref()], &ID).0
}

/// 1 quote unit buys 10 sale units. Soft cap 50, hard cap 100, 5..=40 per wallet, sale runs T0+100..T0+1000.
/// 25% at TGE, then 1000 s cliff-free linear vesting.
fn args(id: u64) -> InitSaleArgs {
    InitSaleArgs {
        sale_id: id, rate_num: 10, rate_den: 1, soft_cap: 50_000_000, hard_cap: 100_000_000,
        min_contribution: 5_000_000, max_per_wallet: 40_000_000, start_ts: T0 + 100, end_ts: T0 + 1_000,
        tge_bps: 2_500, cliff_seconds: 0, vesting_seconds: 1_000,
    }
}

async fn setup() -> (ProgramTestContext, Env) {
    let mut pt = ProgramTest::new("ozran_launchpad", ID, processor!(entry));
    pt.prefer_bpf(false);
    let mut ctx = pt.start_with_context().await;
    set_time(&mut ctx, T0).await;
    let creator = Keypair::new();
    let quote_auth = Keypair::new();
    let fund = system_instruction::transfer(&ctx.payer.pubkey(), &creator.pubkey(), 10_000_000_000);
    send(&mut ctx, &[fund], &[]).await.unwrap();
    let sale_mint = create_mint(&mut ctx, &creator.pubkey(), None).await;
    // Quote mint has a freeze authority, like USDC; that is allowed.
    let quote_mint = create_mint(&mut ctx, &quote_auth.pubkey(), Some(&quote_auth.pubkey())).await;
    mint_to(&mut ctx, &sale_mint, &creator, &creator.pubkey(), 2_000_000_000).await;
    let treasury = Pubkey::new_unique(); // a wallet that has no token account yet: finalize must create it
    (ctx, Env { creator, sale_mint, quote_mint, quote_auth, treasury })
}

fn init_ix(e: &Env, a: InitSaleArgs) -> Instruction {
    let sale = sale_pda(&e.creator.pubkey(), a.sale_id);
    let (tv, qv) = vaults(&sale);
    Instruction {
        program_id: ID,
        accounts: acc::InitializeSale {
            creator: e.creator.pubkey(), sale, token_mint: e.sale_mint, quote_mint: e.quote_mint, token_vault: tv, quote_vault: qv,
            creator_token_account: get_associated_token_address(&e.creator.pubkey(), &e.sale_mint), treasury: e.treasury,
            token_program: spl_token::ID, system_program: solana_sdk::system_program::ID,
        }.to_account_metas(None),
        data: ix::InitializeSale { args: a }.data(),
    }
}

async fn create_sale(ctx: &mut ProgramTestContext, e: &Env, id: u64) -> Pubkey {
    let i = init_ix(e, args(id));
    send(ctx, &[i], &[&e.creator]).await.unwrap();
    sale_pda(&e.creator.pubkey(), id)
}

async fn new_contributor(ctx: &mut ProgramTestContext, e: &Env, quote: u64) -> Keypair {
    let k = Keypair::new();
    let fund = system_instruction::transfer(&ctx.payer.pubkey(), &k.pubkey(), 1_000_000_000);
    send(ctx, &[fund], &[]).await.unwrap();
    mint_to(ctx, &e.quote_mint, &e.quote_auth, &k.pubkey(), quote).await;
    k
}

fn contribute_ix(e: &Env, sale: &Pubkey, who: &Pubkey, amount: u64) -> Instruction {
    Instruction {
        program_id: ID,
        accounts: acc::Contribute {
            contributor: *who, sale: *sale, contribution: contribution_pda(sale, who), quote_mint: e.quote_mint,
            contributor_quote_account: get_associated_token_address(who, &e.quote_mint), quote_vault: vaults(sale).1,
            token_program: spl_token::ID, system_program: solana_sdk::system_program::ID,
        }.to_account_metas(None),
        data: ix::Contribute { amount }.data(),
    }
}

fn finalize_ix(e: &Env, sale: &Pubkey, payer: &Pubkey) -> Instruction {
    let (tv, qv) = vaults(sale);
    Instruction {
        program_id: ID,
        accounts: acc::Finalize {
            payer: *payer, sale: *sale, token_mint: e.sale_mint, quote_mint: e.quote_mint, token_vault: tv, quote_vault: qv,
            treasury: e.treasury, treasury_token_account: get_associated_token_address(&e.treasury, &e.quote_mint),
            creator: e.creator.pubkey(), creator_token_account: get_associated_token_address(&e.creator.pubkey(), &e.sale_mint),
            token_program: spl_token::ID, associated_token_program: spl_associated_token_account::ID, system_program: solana_sdk::system_program::ID,
        }.to_account_metas(None),
        data: ix::Finalize {}.data(),
    }
}

fn claim_ix(e: &Env, sale: &Pubkey, who: &Pubkey, contribution: Pubkey) -> Instruction {
    Instruction {
        program_id: ID,
        accounts: acc::Claim {
            contributor: *who, sale: *sale, contribution, token_mint: e.sale_mint, token_vault: vaults(sale).0,
            contributor_token_account: get_associated_token_address(who, &e.sale_mint),
            token_program: spl_token::ID, associated_token_program: spl_associated_token_account::ID, system_program: solana_sdk::system_program::ID,
        }.to_account_metas(None),
        data: ix::Claim {}.data(),
    }
}

fn refund_ix(e: &Env, sale: &Pubkey, who: &Pubkey) -> Instruction {
    Instruction {
        program_id: ID,
        accounts: acc::Refund {
            contributor: *who, sale: *sale, contribution: contribution_pda(sale, who), quote_mint: e.quote_mint,
            quote_vault: vaults(sale).1, contributor_quote_account: get_associated_token_address(who, &e.quote_mint), token_program: spl_token::ID,
        }.to_account_metas(None),
        data: ix::Refund {}.data(),
    }
}

fn cancel_ix(sale: &Pubkey, creator: &Pubkey) -> Instruction {
    Instruction { program_id: ID, accounts: acc::Cancel { creator: *creator, sale: *sale }.to_account_metas(None), data: ix::Cancel {}.data() }
}

fn reclaim_ix(e: &Env, sale: &Pubkey, creator: &Pubkey) -> Instruction {
    Instruction {
        program_id: ID,
        accounts: acc::ReclaimDeposit {
            creator: *creator, sale: *sale, token_mint: e.sale_mint, token_vault: vaults(sale).0,
            creator_token_account: get_associated_token_address(creator, &e.sale_mint), token_program: spl_token::ID,
        }.to_account_metas(None),
        data: ix::ReclaimDeposit {}.data(),
    }
}

#[tokio::test]
async fn successful_sale_escrows_finalizes_and_vests() {
    let (mut ctx, e) = setup().await;
    let creator_ata = get_associated_token_address(&e.creator.pubkey(), &e.sale_mint);
    let sale = create_sale(&mut ctx, &e, 1).await;
    let (tv, qv) = vaults(&sale);
    assert_eq!(balance(&mut ctx, &tv).await, 1_000_000_000, "deposit = hard cap × rate");
    assert_eq!(balance(&mut ctx, &creator_ata).await, 1_000_000_000);

    let a = new_contributor(&mut ctx, &e, 100_000_000).await;
    let b = new_contributor(&mut ctx, &e, 100_000_000).await;
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&e, &sale, &a.pubkey(), 10_000_000)], &[&a]).await), ours(E::NotStarted), "not started");

    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &a.pubkey(), 30_000_000)], &[&a]).await.unwrap();
    send(&mut ctx, &[contribute_ix(&e, &sale, &b.pubkey(), 25_000_000)], &[&b]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&e, &sale, &a.pubkey(), 15_000_000)], &[&a]).await), ours(E::ExceedsWalletLimit), "per-wallet limit");
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&e, &sale, &b.pubkey(), 4_000_000)], &[&b]).await), ours(E::BelowMinimum), "below minimum");
    assert_eq!(balance(&mut ctx, &qv).await, 55_000_000, "contributions sit in the program vault");

    let s: Sale = fetch(&mut ctx, &sale).await;
    assert_eq!((s.total_raised, s.contributors), (55_000_000, 2));

    assert_eq!(code(send(&mut ctx, &[finalize_ix(&e, &sale, &a.pubkey())], &[&a]).await), ours(E::StillRunning), "still running");
    assert_eq!(code(send(&mut ctx, &[refund_ix(&e, &sale, &a.pubkey())], &[&a]).await), ours(E::RefundUnavailable), "no refund while running");
    let creator = e.creator.insecure_clone();
    assert_eq!(code(send(&mut ctx, &[reclaim_ix(&e, &sale, &creator.pubkey())], &[&creator]).await), ours(E::ReclaimUnavailable), "no reclaim on a live sale");

    set_time(&mut ctx, T0 + 1_000).await;
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&e, &sale, &b.pubkey(), 5_000_000)], &[&b]).await), ours(E::Ended), "ended");
    // Anyone can finalize: here contributor A does, paying for the treasury's token account.
    send(&mut ctx, &[finalize_ix(&e, &sale, &a.pubkey())], &[&a]).await.unwrap();
    let treasury_ata = get_associated_token_address(&e.treasury, &e.quote_mint);
    assert_eq!(balance(&mut ctx, &treasury_ata).await, 55_000_000, "raised funds to the fixed treasury");
    assert_eq!(balance(&mut ctx, &qv).await, 0);
    assert_eq!(balance(&mut ctx, &creator_ata).await, 1_450_000_000, "unsold 450 tokens returned to creator");
    assert_eq!(balance(&mut ctx, &tv).await, 550_000_000, "exactly what contributors are owed");
    assert_eq!(code(send(&mut ctx, &[finalize_ix(&e, &sale, &a.pubkey())], &[&a]).await), ours(E::AlreadyFinalized), "finalize once");
    assert_eq!(code(send(&mut ctx, &[refund_ix(&e, &sale, &a.pubkey())], &[&a]).await), ours(E::RefundUnavailable), "no refund after success");

    // A: 300 tokens. 25% at TGE.
    let ca = contribution_pda(&sale, &a.pubkey());
    let a_ata = get_associated_token_address(&a.pubkey(), &e.sale_mint);
    send(&mut ctx, &[claim_ix(&e, &sale, &a.pubkey(), ca)], &[&a]).await.unwrap();
    assert_eq!(balance(&mut ctx, &a_ata).await, 75_000_000);
    assert_eq!(code(send(&mut ctx, &[claim_ix(&e, &sale, &a.pubkey(), ca)], &[&a]).await), ours(E::NothingToClaim), "nothing new to claim");
    // B cannot claim with A's record.
    assert_eq!(code(send(&mut ctx, &[claim_ix(&e, &sale, &b.pubkey(), ca)], &[&b]).await), Some(CONSTRAINT_SEEDS), "someone else's contribution");

    set_time(&mut ctx, T0 + 1_500).await; // half way through vesting
    send(&mut ctx, &[claim_ix(&e, &sale, &a.pubkey(), ca)], &[&a]).await.unwrap();
    assert_eq!(balance(&mut ctx, &a_ata).await, 187_500_000);

    set_time(&mut ctx, T0 + 5_000).await;
    send(&mut ctx, &[claim_ix(&e, &sale, &a.pubkey(), ca)], &[&a]).await.unwrap();
    let cb = contribution_pda(&sale, &b.pubkey());
    send(&mut ctx, &[claim_ix(&e, &sale, &b.pubkey(), cb)], &[&b]).await.unwrap();
    assert_eq!(balance(&mut ctx, &a_ata).await, 300_000_000);
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&b.pubkey(), &e.sale_mint)).await, 250_000_000);
    assert_eq!(balance(&mut ctx, &tv).await, 0, "vault fully paid out");
    let c: Contribution = fetch(&mut ctx, &ca).await;
    assert_eq!(c.claimed, 300_000_000);
}

#[tokio::test]
async fn failed_sale_refunds_everyone_and_returns_the_deposit() {
    let (mut ctx, e) = setup().await;
    let sale = create_sale(&mut ctx, &e, 2).await;
    let a = new_contributor(&mut ctx, &e, 100_000_000).await;
    set_time(&mut ctx, T0 + 200).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &a.pubkey(), 20_000_000)], &[&a]).await.unwrap();

    set_time(&mut ctx, T0 + 1_000).await;
    assert_eq!(code(send(&mut ctx, &[finalize_ix(&e, &sale, &a.pubkey())], &[&a]).await), ours(E::SoftCapNotReached), "soft cap missed");
    let a_quote = get_associated_token_address(&a.pubkey(), &e.quote_mint);
    send(&mut ctx, &[refund_ix(&e, &sale, &a.pubkey())], &[&a]).await.unwrap();
    assert_eq!(balance(&mut ctx, &a_quote).await, 100_000_000, "full refund");
    assert_eq!(code(send(&mut ctx, &[refund_ix(&e, &sale, &a.pubkey())], &[&a]).await), ours(E::AlreadyRefunded), "refund once");
    let ca = contribution_pda(&sale, &a.pubkey());
    assert_eq!(code(send(&mut ctx, &[claim_ix(&e, &sale, &a.pubkey(), ca)], &[&a]).await), ours(E::NotFinalized), "no tokens from a failed sale");

    // Only the creator can take the deposit back, and only once.
    ata(&mut ctx, &a.pubkey(), &e.sale_mint).await; // give A a sale-token account so only the creator check can stop it
    assert_eq!(code(send(&mut ctx, &[reclaim_ix(&e, &sale, &a.pubkey())], &[&a]).await), ours(E::Unauthorized), "only the creator");
    let creator = e.creator.insecure_clone();
    send(&mut ctx, &[reclaim_ix(&e, &sale, &creator.pubkey())], &[&creator]).await.unwrap();
    let creator_ata = get_associated_token_address(&e.creator.pubkey(), &e.sale_mint);
    assert_eq!(balance(&mut ctx, &creator_ata).await, 2_000_000_000);
    assert_eq!(code(send(&mut ctx, &[reclaim_ix(&e, &sale, &creator.pubkey())], &[&creator]).await), ours(E::ReclaimUnavailable), "reclaim once");
}

#[tokio::test]
async fn cancellation_by_creator_only_and_refunds_follow() {
    let (mut ctx, e) = setup().await;
    let sale = create_sale(&mut ctx, &e, 3).await;
    let a = new_contributor(&mut ctx, &e, 100_000_000).await;
    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &a.pubkey(), 40_000_000)], &[&a]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[cancel_ix(&sale, &a.pubkey())], &[&a]).await), ours(E::Unauthorized), "not the creator");
    let creator = e.creator.insecure_clone();
    send(&mut ctx, &[cancel_ix(&sale, &creator.pubkey())], &[&creator]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&e, &sale, &a.pubkey(), 5_000_000)], &[&a]).await), ours(E::Cancelled), "cancelled");
    send(&mut ctx, &[refund_ix(&e, &sale, &a.pubkey())], &[&a]).await.unwrap();
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&a.pubkey(), &e.quote_mint)).await, 100_000_000);
}

#[tokio::test]
async fn sold_out_sale_can_finalize_early_and_cannot_be_cancelled_after() {
    let (mut ctx, e) = setup().await;
    let sale = create_sale(&mut ctx, &e, 4).await;
    set_time(&mut ctx, T0 + 100).await;
    let mut buyers = vec![];
    for _ in 0..3 {
        buyers.push(new_contributor(&mut ctx, &e, 40_000_000).await);
    }
    for (i, k) in buyers.iter().enumerate() {
        let amt = if i < 2 { 40_000_000 } else { 20_000_000 };
        send(&mut ctx, &[contribute_ix(&e, &sale, &k.pubkey(), amt)], &[k]).await.unwrap();
    }
    let k = &buyers[2];
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&e, &sale, &k.pubkey(), 5_000_000)], &[k]).await), ours(E::HardCapReached), "hard cap");
    send(&mut ctx, &[finalize_ix(&e, &sale, &k.pubkey())], &[k]).await.unwrap();
    let creator = e.creator.insecure_clone();
    assert_eq!(code(send(&mut ctx, &[cancel_ix(&sale, &creator.pubkey())], &[&creator]).await), ours(E::CannotCancel), "cannot cancel a finalized sale");
}

#[tokio::test]
async fn rejects_unsafe_or_invalid_sales() {
    let (mut ctx, mut e) = setup().await;
    // A sale token with a freeze authority could freeze the vault and block claims.
    let creator = e.creator.insecure_clone();
    let freezable = create_mint(&mut ctx, &creator.pubkey(), Some(&creator.pubkey())).await;
    mint_to(&mut ctx, &freezable, &creator, &creator.pubkey(), 2_000_000_000).await;
    let good = e.sale_mint;
    e.sale_mint = freezable;
    let i = init_ix(&e, args(10));
    assert_eq!(code(send(&mut ctx, &[i], &[&creator]).await), ours(E::FreezableSaleToken), "freezable sale token");
    e.sale_mint = good;

    let mut bad = args(11);
    bad.soft_cap = bad.hard_cap + 1;
    let i = init_ix(&e, bad);
    assert_eq!(code(send(&mut ctx, &[i], &[&creator]).await), ours(E::InvalidCaps), "soft cap above hard cap");

    let mut past = args(12);
    past.start_ts = T0 - 2_000;
    past.end_ts = T0 - 1;
    let i = init_ix(&e, past);
    assert_eq!(code(send(&mut ctx, &[i], &[&creator]).await), ours(E::InvalidSchedule), "already over");

    // Someone else cannot create a sale that pulls tokens from the creator's account.
    let mallory = Keypair::new();
    let fund = system_instruction::transfer(&ctx.payer.pubkey(), &mallory.pubkey(), 1_000_000_000);
    send(&mut ctx, &[fund], &[]).await.unwrap();
    let mut i = init_ix(&e, args(13));
    let sale = sale_pda(&mallory.pubkey(), 13);
    let (tv, qv) = vaults(&sale);
    i.accounts[0].pubkey = mallory.pubkey();
    i.accounts[1].pubkey = sale;
    i.accounts[4].pubkey = tv;
    i.accounts[5].pubkey = qv;
    assert_eq!(code(send(&mut ctx, &[i], &[&mallory]).await), Some(CONSTRAINT_TOKEN_OWNER), "creator token account must belong to the signer");
}
