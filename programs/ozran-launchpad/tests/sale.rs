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
        tge_bps: 2_500, cliff_seconds: 0, vesting_seconds: 1_000, guardian: None,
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

fn set_paused_ix(sale: &Pubkey, guardian: &Pubkey, paused: bool) -> Instruction {
    Instruction { program_id: ID, accounts: acc::SetPaused { guardian: *guardian, sale: *sale }.to_account_metas(None), data: ix::SetPaused { paused }.data() }
}
fn renounce_ix(sale: &Pubkey, guardian: &Pubkey) -> Instruction {
    Instruction { program_id: ID, accounts: acc::SetPaused { guardian: *guardian, sale: *sale }.to_account_metas(None), data: ix::RenounceGuardian {}.data() }
}

fn sweep_ix(e: &Env, sale: &Pubkey, payer: &Pubkey) -> Instruction {
    let (tv, qv) = vaults(sale);
    Instruction {
        program_id: ID,
        accounts: acc::Sweep {
            payer: *payer, sale: *sale, token_mint: e.sale_mint, quote_mint: e.quote_mint, token_vault: tv, quote_vault: qv,
            treasury: e.treasury, treasury_token_account: get_associated_token_address(&e.treasury, &e.quote_mint),
            creator: e.creator.pubkey(), creator_token_account: get_associated_token_address(&e.creator.pubkey(), &e.sale_mint),
            token_program: spl_token::ID, associated_token_program: spl_associated_token_account::ID, system_program: solana_sdk::system_program::ID,
        }.to_account_metas(None),
        data: ix::Sweep {}.data(),
    }
}

fn close_ix(sale: &Pubkey, who: &Pubkey) -> Instruction {
    Instruction {
        program_id: ID,
        accounts: acc::CloseContribution { contributor: *who, sale: *sale, contribution: contribution_pda(sale, who) }.to_account_metas(None),
        data: ix::CloseContribution {}.data(),
    }
}

/// Sends `amount` quote tokens straight into an account (a "donation" outside the program).
async fn donate(ctx: &mut ProgramTestContext, mint: &Pubkey, auth: &Keypair, to: &Pubkey, amount: u64) {
    let ix = spl_token::instruction::mint_to(&spl_token::ID, mint, to, &auth.pubkey(), &[], amount).unwrap();
    send(ctx, &[ix], &[auth]).await.unwrap();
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

#[tokio::test]
async fn creator_cannot_cancel_after_soft_cap() {
    let (mut ctx, e) = setup().await;
    let sale = create_sale(&mut ctx, &e, 20).await;
    let a = new_contributor(&mut ctx, &e, 40_000_000).await;
    let b = new_contributor(&mut ctx, &e, 40_000_000).await;
    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &a.pubkey(), 40_000_000)], &[&a]).await.unwrap();
    send(&mut ctx, &[contribute_ix(&e, &sale, &b.pubkey(), 10_000_000)], &[&b]).await.unwrap(); // exactly the soft cap
    let creator = e.creator.insecure_clone();
    assert_eq!(code(send(&mut ctx, &[cancel_ix(&sale, &creator.pubkey())], &[&creator]).await), ours(E::CancelAfterSoftCap));
    let s: Sale = fetch(&mut ctx, &sale).await;
    assert!(!s.cancelled);
}

#[tokio::test]
async fn zero_soft_cap_sale_cancels_only_before_any_contribution() {
    let (mut ctx, e) = setup().await;
    let creator = e.creator.insecure_clone();
    let mut a = args(31);
    a.soft_cap = 0;
    send(&mut ctx, &[init_ix(&e, a)], &[&creator]).await.unwrap();
    let sale = sale_pda(&creator.pubkey(), 31);
    send(&mut ctx, &[cancel_ix(&sale, &creator.pubkey())], &[&creator]).await.unwrap();
    let s: Sale = fetch(&mut ctx, &sale).await;
    assert!(s.cancelled, "nothing raised: cancel allowed even with soft cap 0");

    let mut a = args(32);
    a.soft_cap = 0;
    send(&mut ctx, &[init_ix(&e, a)], &[&creator]).await.unwrap();
    let sale = sale_pda(&creator.pubkey(), 32);
    let x = new_contributor(&mut ctx, &e, 10_000_000).await;
    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), 10_000_000)], &[&x]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[cancel_ix(&sale, &creator.pubkey())], &[&creator]).await), ours(E::CancelAfterSoftCap), "soft cap 0 is reached by any contribution");
}

#[tokio::test]
async fn guardian_pauses_contributions_only() {
    let (mut ctx, e) = setup().await;
    let guardian = Keypair::new();
    let mut a = args(21);
    a.guardian = Some(guardian.pubkey());
    let creator = e.creator.insecure_clone();
    send(&mut ctx, &[init_ix(&e, a)], &[&creator]).await.unwrap();
    let sale = sale_pda(&creator.pubkey(), 21);
    let x = new_contributor(&mut ctx, &e, 100_000_000).await;
    let y = new_contributor(&mut ctx, &e, 100_000_000).await;
    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), 30_000_000)], &[&x]).await.unwrap();

    // Neither the creator nor a contributor can pause; only the guardian.
    assert_eq!(code(send(&mut ctx, &[set_paused_ix(&sale, &creator.pubkey(), true)], &[&creator]).await), ours(E::NotGuardian));
    assert_eq!(code(send(&mut ctx, &[set_paused_ix(&sale, &x.pubkey(), true)], &[&x]).await), ours(E::NotGuardian));
    send(&mut ctx, &[set_paused_ix(&sale, &guardian.pubkey(), true)], &[&guardian]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&e, &sale, &y.pubkey(), 30_000_000)], &[&y]).await), ours(E::ContributionsPaused));
    send(&mut ctx, &[set_paused_ix(&sale, &guardian.pubkey(), false)], &[&guardian]).await.unwrap();
    send(&mut ctx, &[contribute_ix(&e, &sale, &y.pubkey(), 30_000_000)], &[&y]).await.unwrap();

    // Paused again, the sale still finalizes and contributors still claim.
    send(&mut ctx, &[set_paused_ix(&sale, &guardian.pubkey(), true)], &[&guardian]).await.unwrap();
    set_time(&mut ctx, T0 + 1_000).await;
    send(&mut ctx, &[finalize_ix(&e, &sale, &x.pubkey())], &[&x]).await.unwrap();
    send(&mut ctx, &[claim_ix(&e, &sale, &x.pubkey(), contribution_pda(&sale, &x.pubkey()))], &[&x]).await.unwrap();
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&x.pubkey(), &e.sale_mint)).await, 75_000_000);
    assert_eq!(code(send(&mut ctx, &[set_paused_ix(&sale, &guardian.pubkey(), true)], &[&guardian]).await), ours(E::AlreadyFinalized));
}

#[tokio::test]
async fn guardian_can_renounce_only_for_itself_and_only_while_not_paused() {
    let (mut ctx, e) = setup().await;
    let guardian = Keypair::new();
    let mut a = args(24);
    a.guardian = Some(guardian.pubkey());
    let creator = e.creator.insecure_clone();
    send(&mut ctx, &[init_ix(&e, a)], &[&creator]).await.unwrap();
    let sale = sale_pda(&creator.pubkey(), 24);
    let x = new_contributor(&mut ctx, &e, 100_000_000).await;
    set_time(&mut ctx, T0 + 100).await;

    // Only the guardian can renounce: not the creator, not a contributor.
    assert_eq!(code(send(&mut ctx, &[renounce_ix(&sale, &creator.pubkey())], &[&creator]).await), ours(E::NotGuardian));
    assert_eq!(code(send(&mut ctx, &[renounce_ix(&sale, &x.pubkey())], &[&x]).await), ours(E::NotGuardian));
    // Not while paused: renouncing must never leave contributions stuck.
    send(&mut ctx, &[set_paused_ix(&sale, &guardian.pubkey(), true)], &[&guardian]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[renounce_ix(&sale, &guardian.pubkey())], &[&guardian]).await), ours(E::RenounceWhilePaused));
    send(&mut ctx, &[set_paused_ix(&sale, &guardian.pubkey(), false)], &[&guardian]).await.unwrap();

    send(&mut ctx, &[renounce_ix(&sale, &guardian.pubkey())], &[&guardian]).await.unwrap();
    let s: Sale = fetch(&mut ctx, &sale).await;
    assert_eq!((s.guardian, s.paused), (Pubkey::default(), false));
    // Afterwards nobody can pause or renounce again, including the former guardian, and the sale keeps working.
    assert_eq!(code(send(&mut ctx, &[set_paused_ix(&sale, &guardian.pubkey(), true)], &[&guardian]).await), ours(E::NotGuardian));
    assert_eq!(code(send(&mut ctx, &[renounce_ix(&sale, &guardian.pubkey())], &[&guardian]).await), ours(E::NotGuardian));
    send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), 30_000_000)], &[&x]).await.unwrap();
}

#[tokio::test]
async fn sale_without_guardian_cannot_be_paused() {
    let (mut ctx, e) = setup().await;
    let sale = create_sale(&mut ctx, &e, 22).await;
    // Pubkey::default() is the "no guardian" marker; nobody can sign for it, and nobody else matches.
    let k = Keypair::new();
    assert_eq!(code(send(&mut ctx, &[set_paused_ix(&sale, &k.pubkey(), true)], &[&k]).await), ours(E::NotGuardian));
}

#[tokio::test]
async fn refunds_still_work_while_paused_and_after_cancel() {
    let (mut ctx, e) = setup().await;
    let guardian = Keypair::new();
    let mut a = args(23);
    a.guardian = Some(guardian.pubkey());
    let creator = e.creator.insecure_clone();
    send(&mut ctx, &[init_ix(&e, a)], &[&creator]).await.unwrap();
    let sale = sale_pda(&creator.pubkey(), 23);
    let x = new_contributor(&mut ctx, &e, 100_000_000).await;
    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), 20_000_000)], &[&x]).await.unwrap();
    send(&mut ctx, &[set_paused_ix(&sale, &guardian.pubkey(), true)], &[&guardian]).await.unwrap();
    send(&mut ctx, &[cancel_ix(&sale, &creator.pubkey())], &[&creator]).await.unwrap();
    send(&mut ctx, &[refund_ix(&e, &sale, &x.pubkey())], &[&x]).await.unwrap();
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&x.pubkey(), &e.quote_mint)).await, 100_000_000);
}

#[tokio::test]
async fn sweep_moves_only_surplus() {
    let (mut ctx, e) = setup().await;
    // Awkward rate so entitlements round down: 7 sale units per 3 quote units.
    let mut a = args(24);
    a.rate_num = 7;
    a.rate_den = 3;
    let creator = e.creator.insecure_clone();
    send(&mut ctx, &[init_ix(&e, a)], &[&creator]).await.unwrap();
    let sale = sale_pda(&creator.pubkey(), 24);
    let (tv, qv) = vaults(&sale);
    let creator_ata = get_associated_token_address(&creator.pubkey(), &e.sale_mint);
    let treasury_ata = get_associated_token_address(&e.treasury, &e.quote_mint);

    let mut buyers = vec![];
    for amt in [10_000_001u64, 20_000_002, 25_000_001] {
        buyers.push((new_contributor(&mut ctx, &e, amt).await, amt));
    }
    set_time(&mut ctx, T0 + 100).await;
    for (k, amt) in &buyers {
        send(&mut ctx, &[contribute_ix(&e, &sale, &k.pubkey(), *amt)], &[k]).await.unwrap();
    }
    let x = &buyers[0].0;
    assert_eq!(code(send(&mut ctx, &[sweep_ix(&e, &sale, &x.pubkey())], &[x]).await), ours(E::SweepUnavailable), "no sweep while live");

    set_time(&mut ctx, T0 + 1_000).await;
    send(&mut ctx, &[finalize_ix(&e, &sale, &x.pubkey())], &[x]).await.unwrap();
    let s: Sale = fetch(&mut ctx, &sale).await;
    let owed: u64 = buyers.iter().map(|(_, amt)| amt * 7 / 3).sum();
    assert_eq!(s.total_entitled, owed);
    let dust = balance(&mut ctx, &tv).await - owed;
    assert!(dust > 0, "this rate leaves rounding dust");

    // Someone sends extra tokens to both vaults.
    donate(&mut ctx, &e.sale_mint, &creator, &tv, 5).await;
    donate(&mut ctx, &e.quote_mint, &e.quote_auth, &qv, 9).await;
    let before = balance(&mut ctx, &creator_ata).await;
    send(&mut ctx, &[sweep_ix(&e, &sale, &x.pubkey())], &[x]).await.unwrap();
    assert_eq!(balance(&mut ctx, &creator_ata).await - before, dust + 5, "creator gets dust + donation");
    assert_eq!(balance(&mut ctx, &tv).await, owed, "contributors' tokens untouched");
    assert_eq!(balance(&mut ctx, &qv).await, 0);
    assert_eq!(balance(&mut ctx, &treasury_ata).await, 55_000_004 + 9);
    assert_eq!(code(send(&mut ctx, &[sweep_ix(&e, &sale, &x.pubkey())], &[x]).await), ours(E::NothingToSweep), "nothing left");

    // Every contributor can still claim in full.
    set_time(&mut ctx, T0 + 5_000).await;
    for (k, amt) in &buyers {
        send(&mut ctx, &[claim_ix(&e, &sale, &k.pubkey(), contribution_pda(&sale, &k.pubkey()))], &[k]).await.unwrap();
        assert_eq!(balance(&mut ctx, &get_associated_token_address(&k.pubkey(), &e.sale_mint)).await, amt * 7 / 3);
    }
    assert_eq!(balance(&mut ctx, &tv).await, 0);
    let s: Sale = fetch(&mut ctx, &sale).await;
    assert_eq!(s.total_claimed, owed);
}

#[tokio::test]
async fn sweep_after_failure_never_touches_refunds() {
    let (mut ctx, e) = setup().await;
    let sale = create_sale(&mut ctx, &e, 25).await;
    let (_, qv) = vaults(&sale);
    let x = new_contributor(&mut ctx, &e, 20_000_000).await;
    let y = new_contributor(&mut ctx, &e, 10_000_000).await;
    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), 20_000_000)], &[&x]).await.unwrap();
    send(&mut ctx, &[contribute_ix(&e, &sale, &y.pubkey(), 10_000_000)], &[&y]).await.unwrap();
    set_time(&mut ctx, T0 + 1_000).await; // soft cap missed
    donate(&mut ctx, &e.quote_mint, &e.quote_auth, &qv, 7).await;
    send(&mut ctx, &[refund_ix(&e, &sale, &x.pubkey())], &[&x]).await.unwrap();
    // Sweep takes the 7 donated units only; Y's 10 are still owed. The deposit belongs to reclaim, not sweep.
    send(&mut ctx, &[sweep_ix(&e, &sale, &x.pubkey())], &[&x]).await.unwrap();
    assert_eq!(balance(&mut ctx, &qv).await, 10_000_000);
    assert_eq!(balance(&mut ctx, &vaults(&sale).0).await, 1_000_000_000, "deposit left for reclaim");
    send(&mut ctx, &[refund_ix(&e, &sale, &y.pubkey())], &[&y]).await.unwrap();
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&y.pubkey(), &e.quote_mint)).await, 10_000_000);
    let creator = e.creator.insecure_clone();
    send(&mut ctx, &[reclaim_ix(&e, &sale, &creator.pubkey())], &[&creator]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[sweep_ix(&e, &sale, &x.pubkey())], &[&x]).await), ours(E::NothingToSweep));
}

#[tokio::test]
async fn sweep_cannot_be_redirected() {
    let (mut ctx, e) = setup().await;
    let sale = create_sale(&mut ctx, &e, 26).await;
    let x = new_contributor(&mut ctx, &e, 60_000_000).await;
    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), 40_000_000)], &[&x]).await.unwrap();
    let y = new_contributor(&mut ctx, &e, 20_000_000).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &y.pubkey(), 20_000_000)], &[&y]).await.unwrap();
    set_time(&mut ctx, T0 + 1_000).await;
    send(&mut ctx, &[finalize_ix(&e, &sale, &x.pubkey())], &[&x]).await.unwrap();
    donate(&mut ctx, &e.sale_mint, &e.creator.insecure_clone(), &vaults(&sale).0, 100).await;
    // Attacker names itself as creator / treasury.
    let mut i = sweep_ix(&e, &sale, &x.pubkey());
    i.accounts[8].pubkey = x.pubkey(); // creator
    i.accounts[9].pubkey = get_associated_token_address(&x.pubkey(), &e.sale_mint);
    assert!(send(&mut ctx, &[i], &[&x]).await.is_err(), "creator must match the sale");
    let mut i = sweep_ix(&e, &sale, &x.pubkey());
    i.accounts[6].pubkey = x.pubkey(); // treasury
    i.accounts[7].pubkey = get_associated_token_address(&x.pubkey(), &e.quote_mint);
    assert!(send(&mut ctx, &[i], &[&x]).await.is_err(), "treasury must match the sale");
}

#[tokio::test]
async fn contributions_close_only_when_settled() {
    let (mut ctx, e) = setup().await;
    let sale = create_sale(&mut ctx, &e, 27).await;
    let x = new_contributor(&mut ctx, &e, 40_000_000).await;
    let y = new_contributor(&mut ctx, &e, 20_000_000).await;
    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), 40_000_000)], &[&x]).await.unwrap();
    send(&mut ctx, &[contribute_ix(&e, &sale, &y.pubkey(), 20_000_000)], &[&y]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[close_ix(&sale, &x.pubkey())], &[&x]).await), ours(E::ContributionOpen), "live sale");
    set_time(&mut ctx, T0 + 1_000).await;
    send(&mut ctx, &[finalize_ix(&e, &sale, &x.pubkey())], &[&x]).await.unwrap();
    let cx = contribution_pda(&sale, &x.pubkey());
    send(&mut ctx, &[claim_ix(&e, &sale, &x.pubkey(), cx)], &[&x]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[close_ix(&sale, &x.pubkey())], &[&x]).await), ours(E::ContributionOpen), "still vesting");
    // Y cannot close X's record.
    let mut i = close_ix(&sale, &y.pubkey());
    i.accounts[2].pubkey = cx;
    assert_eq!(code(send(&mut ctx, &[i], &[&y]).await), Some(CONSTRAINT_SEEDS));
    set_time(&mut ctx, T0 + 5_000).await;
    send(&mut ctx, &[claim_ix(&e, &sale, &x.pubkey(), cx)], &[&x]).await.unwrap();
    let lamports = ctx.banks_client.get_balance(x.pubkey()).await.unwrap();
    send(&mut ctx, &[close_ix(&sale, &x.pubkey())], &[&x]).await.unwrap();
    assert!(ctx.banks_client.get_account(cx).await.unwrap().is_none(), "closed");
    assert!(ctx.banks_client.get_balance(x.pubkey()).await.unwrap() > lamports, "rent returned");
    // A closed record cannot be used to claim again.
    assert!(send(&mut ctx, &[claim_ix(&e, &sale, &x.pubkey(), cx)], &[&x]).await.is_err());
}

#[tokio::test]
async fn start_time_cannot_be_far_in_the_past() {
    let (mut ctx, e) = setup().await;
    let creator = e.creator.insecure_clone();
    let mut a = args(28);
    a.start_ts = T0 - 601;
    assert_eq!(code(send(&mut ctx, &[init_ix(&e, a)], &[&creator]).await), ours(E::InvalidSchedule));
    let mut a = args(29);
    a.start_ts = T0 - 600;
    send(&mut ctx, &[init_ix(&e, a)], &[&creator]).await.unwrap();
}

/// Random contribution sequences (deterministic LCG): after every step the vault covers every entitlement,
/// total_entitled matches the per-wallet sum, and after full vesting the vault pays out exactly.
#[tokio::test]
async fn randomized_accounting_invariant() {
    let (mut ctx, e) = setup().await;
    let mut seed = 0x5eed_u64;
    let mut rnd = |m: u64| { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) % m };
    let mut a = args(30);
    a.rate_num = 13;
    a.rate_den = 7;
    let creator = e.creator.insecure_clone();
    send(&mut ctx, &[init_ix(&e, a)], &[&creator]).await.unwrap();
    let sale = sale_pda(&creator.pubkey(), 30);
    let (tv, _) = vaults(&sale);
    let mut wallets: Vec<(Keypair, u64)> = vec![];
    for _ in 0..4 {
        wallets.push((new_contributor(&mut ctx, &e, 40_000_000).await, 0));
    }
    set_time(&mut ctx, T0 + 100).await;
    for _ in 0..16 {
        let i = rnd(4) as usize;
        let amt = 5_000_000 + rnd(9_000_000);
        let (k, total) = &mut wallets[i];
        if send(&mut ctx, &[contribute_ix(&e, &sale, &k.pubkey(), amt)], &[&*k]).await.is_ok() {
            *total += amt;
        }
        let s: Sale = fetch(&mut ctx, &sale).await;
        let sum: u64 = wallets.iter().map(|(_, t)| t * 13 / 7).sum();
        assert_eq!(s.total_entitled, sum);
        assert!(balance(&mut ctx, &tv).await >= s.total_entitled);
    }
    set_time(&mut ctx, T0 + 1_000).await;
    let s: Sale = fetch(&mut ctx, &sale).await;
    assert!(s.total_raised >= s.soft_cap, "seed must produce a successful sale, otherwise this test checks nothing");
    send(&mut ctx, &[finalize_ix(&e, &sale, &creator.pubkey())], &[&creator]).await.unwrap();
    for t in [T0 + 1_000, T0 + 1_333, T0 + 1_777, T0 + 9_999] {
        set_time(&mut ctx, t).await;
        for (k, total) in &wallets {
            if *total > 0 {
                let _ = send(&mut ctx, &[claim_ix(&e, &sale, &k.pubkey(), contribution_pda(&sale, &k.pubkey()))], &[k]).await;
            }
        }
    }
    let s: Sale = fetch(&mut ctx, &sale).await;
    assert_eq!(s.total_claimed, s.total_entitled);
    let left = balance(&mut ctx, &tv).await;
    assert_eq!(left, math_dust(s.total_raised, s.total_entitled));
}

fn math_dust(raised: u64, entitled: u64) -> u64 { raised * 13 / 7 - entitled }

// ---------------------------------------------------------------- adversarial: account substitution, time boundaries, replay

/// Simulates (nothing is committed) and returns the instruction error, if the program rejected the instruction.
/// Anything else (a transport error, a bad blockhash, or success) is returned as Err so callers cannot mistake it for a rejection.
async fn simulate_rejection(ctx: &mut ProgramTestContext, ixs: &[Instruction], signers: &[&Keypair]) -> Result<InstructionError, String> {
    let bh = ctx.banks_client.get_latest_blockhash().await.unwrap();
    let mut all: Vec<&Keypair> = vec![&ctx.payer];
    all.extend_from_slice(signers);
    let tx = Transaction::new_signed_with_payer(ixs, Some(&ctx.payer.pubkey()), &all, bh);
    let sim = ctx.banks_client.simulate_transaction(tx).await.map_err(|e| format!("transport: {e}"))?;
    match sim.result {
        Some(Err(TransactionError::InstructionError(_, e))) => Ok(e),
        Some(Ok(())) => Err("ACCEPTED".into()),
        other => Err(format!("not a program rejection: {other:?}")),
    }
}

/// A token account at a random address whose owner is `owner` (e.g. a sale PDA): looks like a vault, is not the vault.
async fn fake_token_account(ctx: &mut ProgramTestContext, mint: &Pubkey, owner: &Pubkey) -> Pubkey {
    let k = Keypair::new();
    let rent = ctx.banks_client.get_rent().await.unwrap().minimum_balance(spl_token::state::Account::LEN);
    let ixs = [
        system_instruction::create_account(&ctx.payer.pubkey(), &k.pubkey(), rent, spl_token::state::Account::LEN as u64, &spl_token::ID),
        spl_token::instruction::initialize_account3(&spl_token::ID, &k.pubkey(), mint, owner).unwrap(),
    ];
    send(ctx, &ixs, &[&k]).await.unwrap();
    k.pubkey()
}

/// Two live sales on the same mints but with different creators and treasuries, an attacker (`x`) who contributed to
/// both, a victim (`v`) who contributed to the first, and a list of look-alike accounts an attacker could pass instead.
struct World {
    e: Env,
    e2: Env,
    sale: Pubkey,
    sale2: Pubkey,
    x: Keypair,
    v: Keypair,
    guardian: Keypair,
    decoys: Vec<Pubkey>,
}

async fn world(x_amount: u64, v_amount: u64) -> (ProgramTestContext, World) {
    let (mut ctx, e) = setup().await;
    let guardian = Keypair::new();
    let mut a = args(50);
    a.guardian = Some(guardian.pubkey());
    let creator = e.creator.insecure_clone();
    send(&mut ctx, &[init_ix(&e, a)], &[&creator]).await.unwrap();
    let sale = sale_pda(&creator.pubkey(), 50);

    // Second creator, same mints, own treasury, no guardian.
    let creator2 = Keypair::new();
    let fund = system_instruction::transfer(&ctx.payer.pubkey(), &creator2.pubkey(), 5_000_000_000);
    send(&mut ctx, &[fund], &[]).await.unwrap();
    mint_to(&mut ctx, &e.sale_mint, &creator, &creator2.pubkey(), 2_000_000_000).await;
    let e2 = Env { creator: creator2, sale_mint: e.sale_mint, quote_mint: e.quote_mint, quote_auth: e.quote_auth.insecure_clone(), treasury: Pubkey::new_unique() };
    let c2 = e2.creator.insecure_clone();
    send(&mut ctx, &[init_ix(&e2, args(50))], &[&c2]).await.unwrap();
    let sale2 = sale_pda(&c2.pubkey(), 50);

    let x = new_contributor(&mut ctx, &e, 80_000_000).await;
    let v = new_contributor(&mut ctx, &e, 40_000_000).await;
    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), x_amount)], &[&x]).await.unwrap();
    send(&mut ctx, &[contribute_ix(&e, &sale, &v.pubkey(), v_amount)], &[&v]).await.unwrap();
    send(&mut ctx, &[contribute_ix(&e2, &sale2, &x.pubkey(), 5_000_000)], &[&x]).await.unwrap();

    let other_mint = create_mint(&mut ctx, &x.pubkey(), None).await;
    let (tv, qv) = vaults(&sale);
    let (tv2, qv2) = vaults(&sale2);
    let fake_tv = fake_token_account(&mut ctx, &e.sale_mint, &sale).await;
    let fake_qv = fake_token_account(&mut ctx, &e.quote_mint, &sale).await;
    donate(&mut ctx, &e.quote_mint, &e.quote_auth.insecure_clone(), &fake_qv, 1_000_000).await;
    let x_sale_ata = ata(&mut ctx, &x.pubkey(), &e.sale_mint).await;
    let v_sale_ata = ata(&mut ctx, &v.pubkey(), &e.sale_mint).await;
    let t2_quote_ata = ata(&mut ctx, &e2.treasury, &e.quote_mint).await;
    let decoys = vec![
        // the other sale and everything that belongs to it
        sale2, tv2, qv2, e2.creator.pubkey(), e2.treasury, t2_quote_ata,
        get_associated_token_address(&e2.creator.pubkey(), &e.sale_mint), contribution_pda(&sale2, &x.pubkey()),
        // the attacker's and the victim's own accounts
        x.pubkey(), x_sale_ata, get_associated_token_address(&x.pubkey(), &e.quote_mint),
        v.pubkey(), v_sale_ata, get_associated_token_address(&v.pubkey(), &e.quote_mint), contribution_pda(&sale, &v.pubkey()),
        contribution_pda(&sale, &x.pubkey()),
        // look-alikes: token accounts owned by the sale PDA that are not its vaults, a different mint, the swapped vault
        fake_tv, fake_qv, other_mint, tv, qv,
        // an account that does not exist, and the wrong program
        Pubkey::new_unique(), spl_associated_token_account::ID,
    ];
    (ctx, World { e, e2, sale, sale2, x, v, guardian, decoys })
}

/// Replaces every non-signer account of `ix`, one at a time, with every decoy, and requires each attempt to fail.
/// Returns how many substitutions were tried. The caller then sends `ix` unchanged and requires it to succeed,
/// which shows that the failures came from the substitution and not from the sale's state.
async fn substitution_matrix(ctx: &mut ProgramTestContext, name: &str, ix: &Instruction, signers: &[&Keypair], decoys: &[Pubkey]) -> usize {
    let mut tried = 0;
    for i in 0..ix.accounts.len() {
        if ix.accounts[i].is_signer {
            continue;
        }
        for d in decoys {
            if *d == ix.accounts[i].pubkey {
                continue;
            }
            let mut bad = ix.clone();
            bad.accounts[i].pubkey = *d;
            match simulate_rejection(ctx, &[bad], signers).await {
                Err(why) => panic!("{name}: account #{i} replaced by {d}: {why}"),
                Ok(InstructionError::Custom(_)) => {}
                Ok(other) => eprintln!("NON-CUSTOM {name} #{i} <- {d}: {other:?}"),
            }
            tried += 1;
        }
    }
    tried
}

#[tokio::test]
async fn every_account_substitution_is_rejected_on_the_refund_path() {
    let (mut ctx, w) = world(20_000_000, 10_000_000).await; // 30 raised: below the soft cap
    let (x, v, g) = (w.x.insecure_clone(), w.v.insecure_clone(), w.guardian.insecure_clone());
    let creator = w.e.creator.insecure_clone();
    let mut n = 0;

    let ix = contribute_ix(&w.e, &w.sale, &x.pubkey(), 5_000_000);
    n += substitution_matrix(&mut ctx, "contribute", &ix, &[&x], &w.decoys).await;
    send(&mut ctx, &[ix], &[&x]).await.unwrap();

    let ix = set_paused_ix(&w.sale, &g.pubkey(), true);
    n += substitution_matrix(&mut ctx, "set_paused", &ix, &[&g], &w.decoys).await;
    send(&mut ctx, &[ix], &[&g]).await.unwrap();
    send(&mut ctx, &[set_paused_ix(&w.sale, &g.pubkey(), false)], &[&g]).await.unwrap();

    let ix = renounce_ix(&w.sale, &g.pubkey());
    n += substitution_matrix(&mut ctx, "renounce_guardian", &ix, &[&g], &w.decoys).await;
    send(&mut ctx, &[ix], &[&g]).await.unwrap();

    let ix = cancel_ix(&w.sale, &creator.pubkey());
    n += substitution_matrix(&mut ctx, "cancel", &ix, &[&creator], &w.decoys).await;
    send(&mut ctx, &[ix], &[&creator]).await.unwrap();

    let (_, qv) = vaults(&w.sale);
    let before = balance(&mut ctx, &qv).await;
    let ix = refund_ix(&w.e, &w.sale, &x.pubkey());
    n += substitution_matrix(&mut ctx, "refund", &ix, &[&x], &w.decoys).await;
    assert_eq!(balance(&mut ctx, &qv).await, before, "no failed attempt moved funds");
    send(&mut ctx, &[ix], &[&x]).await.unwrap();
    assert_eq!(before - balance(&mut ctx, &qv).await, 25_000_000, "x got exactly its own contribution back");

    let ix = reclaim_ix(&w.e, &w.sale, &creator.pubkey());
    n += substitution_matrix(&mut ctx, "reclaim_deposit", &ix, &[&creator], &w.decoys).await;
    send(&mut ctx, &[ix], &[&creator]).await.unwrap();

    // Stray sale tokens after the reclaim are surplus; sweep must still go only to this sale's creator.
    donate(&mut ctx, &w.e.sale_mint, &creator, &vaults(&w.sale).0, 777).await;
    let ix = sweep_ix(&w.e, &w.sale, &x.pubkey());
    n += substitution_matrix(&mut ctx, "sweep (failed sale)", &ix, &[&x], &w.decoys).await;
    send(&mut ctx, &[ix], &[&x]).await.unwrap();

    let ix = close_ix(&w.sale, &x.pubkey());
    n += substitution_matrix(&mut ctx, "close_contribution", &ix, &[&x], &w.decoys).await;
    send(&mut ctx, &[ix], &[&x]).await.unwrap();

    // The victim's refund is untouched by everything above.
    let vq = get_associated_token_address(&v.pubkey(), &w.e.quote_mint);
    let vb = balance(&mut ctx, &vq).await;
    send(&mut ctx, &[refund_ix(&w.e, &w.sale, &v.pubkey())], &[&v]).await.unwrap();
    assert_eq!(balance(&mut ctx, &vq).await - vb, 10_000_000);
    // The second sale is untouched too.
    let s2: Sale = fetch(&mut ctx, &w.sale2).await;
    assert_eq!((s2.total_raised, s2.cancelled, s2.paused), (5_000_000, false, false));
    assert!(n > 300, "matrix too small: {n}");
    println!("refund path: {n} substitutions rejected");
}

#[tokio::test]
async fn every_account_substitution_is_rejected_on_the_success_path() {
    let (mut ctx, w) = world(30_000_000, 20_000_000).await; // 50 raised: soft cap reached
    let (x, v) = (w.x.insecure_clone(), w.v.insecure_clone());
    let creator = w.e.creator.insecure_clone();
    let mut n = 0;
    set_time(&mut ctx, T0 + 1_000).await;

    let ix = finalize_ix(&w.e, &w.sale, &x.pubkey());
    n += substitution_matrix(&mut ctx, "finalize", &ix, &[&x], &w.decoys).await;
    send(&mut ctx, &[ix], &[&x]).await.unwrap();
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&w.e.treasury, &w.e.quote_mint)).await, 50_000_000, "raised funds reached the sale's own treasury");

    let (tv, _) = vaults(&w.sale);
    let before = balance(&mut ctx, &tv).await;
    let cx = contribution_pda(&w.sale, &x.pubkey());
    let ix = claim_ix(&w.e, &w.sale, &x.pubkey(), cx);
    n += substitution_matrix(&mut ctx, "claim", &ix, &[&x], &w.decoys).await;
    assert_eq!(balance(&mut ctx, &tv).await, before, "no failed attempt moved tokens");
    send(&mut ctx, &[ix], &[&x]).await.unwrap();
    assert_eq!(before - balance(&mut ctx, &tv).await, 300_000_000 / 4, "x got its own 25% TGE share only");

    donate(&mut ctx, &w.e.sale_mint, &creator, &tv, 999).await;
    let ix = sweep_ix(&w.e, &w.sale, &v.pubkey());
    n += substitution_matrix(&mut ctx, "sweep (finalized sale)", &ix, &[&v], &w.decoys).await;
    send(&mut ctx, &[ix], &[&v]).await.unwrap();

    set_time(&mut ctx, T0 + 5_000).await;
    send(&mut ctx, &[claim_ix(&w.e, &w.sale, &x.pubkey(), cx)], &[&x]).await.unwrap();
    let ix = close_ix(&w.sale, &x.pubkey());
    n += substitution_matrix(&mut ctx, "close_contribution (claimed)", &ix, &[&x], &w.decoys).await;
    send(&mut ctx, &[ix], &[&x]).await.unwrap();

    // The victim can still claim everything it is owed, and the vault ends with only rounding dust (none at this rate).
    send(&mut ctx, &[claim_ix(&w.e, &w.sale, &v.pubkey(), contribution_pda(&w.sale, &v.pubkey()))], &[&v]).await.unwrap();
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&v.pubkey(), &w.e.sale_mint)).await, 200_000_000);
    assert_eq!(balance(&mut ctx, &tv).await, 0);
    let _ = &w.e2;
    assert!(n > 200, "matrix too small: {n}");
    println!("success path: {n} substitutions rejected");
}

#[tokio::test]
async fn time_boundaries_are_exact() {
    let (mut ctx, e) = setup().await;
    let sale = create_sale(&mut ctx, &e, 60).await; // runs T0+100 .. T0+1000
    let x = new_contributor(&mut ctx, &e, 80_000_000).await;
    let creator = e.creator.insecure_clone();

    set_time(&mut ctx, T0 + 99).await;
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), 5_000_000)], &[&x]).await), ours(E::NotStarted), "one second early");
    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), 5_000_000)], &[&x]).await.unwrap();
    set_time(&mut ctx, T0 + 999).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), 6_000_000)], &[&x]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[refund_ix(&e, &sale, &x.pubkey())], &[&x]).await), ours(E::RefundUnavailable), "not over yet");
    set_time(&mut ctx, T0 + 1_000).await;
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&e, &sale, &x.pubkey(), 7_000_000)], &[&x]).await), ours(E::Ended), "end is exclusive");
    assert_eq!(code(send(&mut ctx, &[cancel_ix(&sale, &creator.pubkey())], &[&creator]).await), ours(E::CannotCancel), "no cancel at the end");
    assert_eq!(code(send(&mut ctx, &[finalize_ix(&e, &sale, &x.pubkey())], &[&x]).await), ours(E::SoftCapNotReached));
    send(&mut ctx, &[refund_ix(&e, &sale, &x.pubkey())], &[&x]).await.unwrap();

    // Successful sale with a cliff: only the TGE share before the cliff ends, linear after, everything at the end.
    let mut a = args(61);
    a.cliff_seconds = 300;
    a.vesting_seconds = 1_000;
    set_time(&mut ctx, T0).await;
    send(&mut ctx, &[init_ix(&e, a)], &[&creator]).await.unwrap();
    let sale = sale_pda(&creator.pubkey(), 61);
    let y = new_contributor(&mut ctx, &e, 40_000_000).await;
    let z = new_contributor(&mut ctx, &e, 40_000_000).await;
    set_time(&mut ctx, T0 + 100).await;
    send(&mut ctx, &[contribute_ix(&e, &sale, &y.pubkey(), 40_000_000)], &[&y]).await.unwrap();
    send(&mut ctx, &[contribute_ix(&e, &sale, &z.pubkey(), 20_000_000)], &[&z]).await.unwrap();
    set_time(&mut ctx, T0 + 999).await;
    assert_eq!(code(send(&mut ctx, &[finalize_ix(&e, &sale, &y.pubkey())], &[&y]).await), ours(E::StillRunning), "one second early");
    set_time(&mut ctx, T0 + 1_000).await;
    send(&mut ctx, &[finalize_ix(&e, &sale, &y.pubkey())], &[&y]).await.unwrap();
    let cy = contribution_pda(&sale, &y.pubkey());
    let ya = get_associated_token_address(&y.pubkey(), &e.sale_mint);
    send(&mut ctx, &[claim_ix(&e, &sale, &y.pubkey(), cy)], &[&y]).await.unwrap();
    assert_eq!(balance(&mut ctx, &ya).await, 100_000_000, "25% of 400,000,000 at TGE");
    set_time(&mut ctx, T0 + 1_299).await;
    assert_eq!(code(send(&mut ctx, &[claim_ix(&e, &sale, &y.pubkey(), cy)], &[&y]).await), ours(E::NothingToClaim), "cliff not over");
    set_time(&mut ctx, T0 + 1_300).await;
    assert_eq!(code(send(&mut ctx, &[claim_ix(&e, &sale, &y.pubkey(), cy)], &[&y]).await), ours(E::NothingToClaim), "cliff end: 0 s vested");
    set_time(&mut ctx, T0 + 1_301).await;
    send(&mut ctx, &[claim_ix(&e, &sale, &y.pubkey(), cy)], &[&y]).await.unwrap();
    assert_eq!(balance(&mut ctx, &ya).await, 100_000_000 + 300_000, "1 s of 1000 s on 300,000,000");
    set_time(&mut ctx, T0 + 2_299).await;
    send(&mut ctx, &[claim_ix(&e, &sale, &y.pubkey(), cy)], &[&y]).await.unwrap();
    assert_eq!(balance(&mut ctx, &ya).await, 100_000_000 + 299_700_000);
    set_time(&mut ctx, T0 + 2_300).await;
    send(&mut ctx, &[claim_ix(&e, &sale, &y.pubkey(), cy)], &[&y]).await.unwrap();
    assert_eq!(balance(&mut ctx, &ya).await, 400_000_000, "fully vested");
    set_time(&mut ctx, T0 + 99_999).await;
    assert_eq!(code(send(&mut ctx, &[claim_ix(&e, &sale, &y.pubkey(), cy)], &[&y]).await), ours(E::NothingToClaim), "never more than the entitlement");
}

#[tokio::test]
async fn repeating_an_instruction_inside_one_transaction_cannot_pay_twice() {
    let (mut ctx, w) = world(30_000_000, 20_000_000).await;
    let (x, v) = (w.x.insecure_clone(), w.v.insecure_clone());
    let creator = w.e.creator.insecure_clone();

    // Creating the same sale again is impossible: the account already exists.
    assert!(send(&mut ctx, &[init_ix(&w.e, args(50))], &[&creator]).await.is_err());
    // Two contributions in one transaction are fine, but only up to the wallet limit, all or nothing.
    let qa = get_associated_token_address(&x.pubkey(), &w.e.quote_mint);
    let before = balance(&mut ctx, &qa).await;
    let c = contribute_ix(&w.e, &w.sale, &x.pubkey(), 6_000_000);
    let c2 = contribute_ix(&w.e, &w.sale, &x.pubkey(), 5_000_000); // 30 + 6 + 5 = 41 > 40 per wallet
    assert_eq!(code(send(&mut ctx, &[c, c2], &[&x]).await), ours(E::ExceedsWalletLimit));
    assert_eq!(balance(&mut ctx, &qa).await, before, "the whole transaction rolled back");
    // Absurd amounts fail cleanly.
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&w.e, &w.sale, &x.pubkey(), u64::MAX)], &[&x]).await), ours(E::ExceedsHardCap));
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&w.e, &w.sale, &x.pubkey(), 0)], &[&x]).await), ours(E::BelowMinimum));

    set_time(&mut ctx, T0 + 1_000).await;
    let f = finalize_ix(&w.e, &w.sale, &x.pubkey());
    let mut f2 = f.clone();
    f2.data = ix::Finalize {}.data();
    assert_eq!(code(send(&mut ctx, &[f.clone(), f2], &[&x]).await), ours(E::AlreadyFinalized), "double finalize in one tx");
    let s: Sale = fetch(&mut ctx, &w.sale).await;
    assert!(!s.finalized, "rolled back");
    send(&mut ctx, &[f], &[&x]).await.unwrap();

    let cx = contribution_pda(&w.sale, &x.pubkey());
    let xa = get_associated_token_address(&x.pubkey(), &w.e.sale_mint);
    let claim = claim_ix(&w.e, &w.sale, &x.pubkey(), cx);
    assert_eq!(code(send(&mut ctx, &[claim.clone(), claim.clone()], &[&x]).await), ours(E::NothingToClaim), "double claim in one tx");
    assert_eq!(balance(&mut ctx, &xa).await, 0, "rolled back");
    send(&mut ctx, &[claim], &[&x]).await.unwrap();
    assert_eq!(balance(&mut ctx, &xa).await, 75_000_000);

    // Refund path: a cancelled sale, two refunds in one transaction.
    let (mut ctx, w) = world(20_000_000, 10_000_000).await;
    let x = w.x.insecure_clone();
    let creator = w.e.creator.insecure_clone();
    send(&mut ctx, &[cancel_ix(&w.sale, &creator.pubkey())], &[&creator]).await.unwrap();
    let qa = get_associated_token_address(&x.pubkey(), &w.e.quote_mint);
    let before = balance(&mut ctx, &qa).await;
    let r = refund_ix(&w.e, &w.sale, &x.pubkey());
    assert_eq!(code(send(&mut ctx, &[r.clone(), r.clone()], &[&x]).await), ours(E::AlreadyRefunded), "double refund in one tx");
    assert_eq!(balance(&mut ctx, &qa).await, before, "rolled back");
    send(&mut ctx, &[r.clone()], &[&x]).await.unwrap();
    assert_eq!(balance(&mut ctx, &qa).await - before, 20_000_000);
    // Refund, close the record, and try to refund again with a fresh record: the sale no longer accepts contributions.
    send(&mut ctx, &[close_ix(&w.sale, &x.pubkey())], &[&x]).await.unwrap();
    assert!(send(&mut ctx, &[r], &[&x]).await.is_err(), "no record, no refund");
    assert_eq!(code(send(&mut ctx, &[contribute_ix(&w.e, &w.sale, &x.pubkey(), 5_000_000)], &[&x]).await), ours(E::Cancelled));
    // Reclaiming the deposit twice: the second time fails.
    let rc = reclaim_ix(&w.e, &w.sale, &creator.pubkey());
    assert_eq!(code(send(&mut ctx, &[rc.clone(), rc], &[&creator]).await), ours(E::ReclaimUnavailable), "double reclaim in one tx");
    let _ = v;
}
