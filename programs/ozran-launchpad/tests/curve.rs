//! Bonding curve, graduation, Raydium CPMM migration, LP lock and token locks / vesting, end to end.
//! The launchpad program runs natively; SPL Token, the Associated Token program and (for migration) the REAL Raydium
//! CPMM Devnet binary run as on chain (binary from scripts/fetch-programs.ts in .cache/; migration tests are skipped,
//! with a message, when it is absent).
#![allow(deprecated)]

use anchor_lang::{solana_program::program_pack::Pack, AccountDeserialize, InstructionData, ToAccountMetas};
use anchor_spl::associated_token::{get_associated_token_address, spl_associated_token_account};
use anchor_spl::token::spl_token;
use base64::Engine;
use ozran_launchpad::curve_math as cm;
use ozran_launchpad::errors::{CurveError as E, LaunchpadError};
use ozran_launchpad::{accounts as acc, instruction as ix, CreateCurveArgs, CreateLockArgs, Curve, CurveStatus, LockCategory, LpMode, TokenLock, ID, PLATFORM_TREASURY};
use solana_program_test::{processor, BanksClientError, ProgramTest, ProgramTestBanksClientExt, ProgramTestContext};
use solana_sdk::{
    account::Account, account_info::AccountInfo, clock::Clock, entrypoint::ProgramResult, instruction::Instruction,
    instruction::InstructionError, pubkey, pubkey::Pubkey, signature::Keypair, signer::Signer, system_instruction, system_program,
    sysvar, transaction::Transaction, transaction::TransactionError,
};
use std::path::PathBuf;

fn entry<'a, 'b, 'c>(program_id: &'a Pubkey, accounts: &'b [AccountInfo<'c>], data: &[u8]) -> ProgramResult {
    let accounts: &'c [AccountInfo<'c>] = unsafe { std::mem::transmute(accounts) };
    ozran_launchpad::entry(program_id, accounts, data)
}
fn code(r: Result<(), BanksClientError>) -> Option<u32> {
    match r {
        Err(BanksClientError::TransactionError(TransactionError::InstructionError(_, InstructionError::Custom(c)))) => Some(c),
        Err(BanksClientError::SimulationError { err: TransactionError::InstructionError(_, InstructionError::Custom(c)), .. }) => Some(c),
        _ => None,
    }
}
fn ours(e: E) -> Option<u32> { Some(u32::from(e)) }

const T0: i64 = 1_800_000_000;
const SOL: u64 = 1_000_000_000;
const TOK: u64 = 1_000_000; // 6 decimals
const CPMM: Pubkey = pubkey!("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb");
const CPMM_CONFIG: Pubkey = pubkey!("5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy");
const CPMM_FEE: Pubkey = pubkey!("3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy");
const WSOL: Pubkey = spl_token::native_mint::ID;

fn cache(f: &str) -> PathBuf { PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../.cache").join(f) }
fn cpmm_ready() -> bool {
    let ok = cache("cpmm_devnet.so").exists() && cache("cpmm_devnet_config.json").exists();
    if !ok { eprintln!("SKIPPED: run `npx tsx scripts/fetch-programs.ts` to fetch the CPMM binary"); }
    ok
}
fn pda(seeds: &[&[u8]]) -> Pubkey { Pubkey::find_program_address(seeds, &ID).0 }
fn cpda(seeds: &[&[u8]]) -> Pubkey { Pubkey::find_program_address(seeds, &CPMM).0 }

async fn send(ctx: &mut ProgramTestContext, ixs: &[Instruction], signers: &[&Keypair]) -> Result<(), BanksClientError> {
    let bh = ctx.banks_client.get_new_latest_blockhash(&ctx.last_blockhash).await.unwrap();
    ctx.last_blockhash = bh;
    let mut all: Vec<&Keypair> = vec![&ctx.payer];
    all.extend_from_slice(signers);
    let tx = Transaction::new_signed_with_payer(ixs, Some(&ctx.payer.pubkey()), &all, bh);
    ctx.banks_client.process_transaction(tx).await
}
async fn set_time(ctx: &mut ProgramTestContext, t: i64) {
    let mut c: Clock = ctx.banks_client.get_sysvar().await.unwrap();
    c.unix_timestamp = t;
    ctx.set_sysvar(&c);
}
async fn next_slot(ctx: &mut ProgramTestContext) {
    let c: Clock = ctx.banks_client.get_sysvar().await.unwrap();
    ctx.warp_to_slot(c.slot + 2).unwrap();
}
async fn funded(ctx: &mut ProgramTestContext, lamports: u64) -> Keypair {
    let k = Keypair::new();
    send(ctx, &[system_instruction::transfer(&ctx.payer.pubkey(), &k.pubkey(), lamports)], &[]).await.unwrap();
    k
}
async fn lamports(ctx: &mut ProgramTestContext, a: &Pubkey) -> u64 { ctx.banks_client.get_balance(*a).await.unwrap() }
async fn tokens(ctx: &mut ProgramTestContext, a: &Pubkey) -> u64 {
    match ctx.banks_client.get_account(*a).await.unwrap() {
        Some(x) => spl_token::state::Account::unpack(&x.data).map(|t| t.amount).unwrap_or(0),
        None => 0,
    }
}
async fn supply(ctx: &mut ProgramTestContext, mint: &Pubkey) -> u64 {
    let a = ctx.banks_client.get_account(*mint).await.unwrap().unwrap();
    spl_token::state::Mint::unpack(&a.data).unwrap().supply
}
async fn fetch<T: AccountDeserialize>(ctx: &mut ProgramTestContext, key: &Pubkey) -> T {
    let a = ctx.banks_client.get_account(*key).await.unwrap().unwrap();
    T::try_deserialize(&mut a.data.as_slice()).unwrap()
}
fn ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey { get_associated_token_address(owner, mint) }
fn create_ata(payer: &Pubkey, owner: &Pubkey, mint: &Pubkey) -> Instruction {
    spl_associated_token_account::instruction::create_associated_token_account_idempotent(payer, owner, mint, &spl_token::ID)
}

struct Env { creator: Keypair, mint: Pubkey, treasury: Pubkey }

async fn start(with_cpmm: bool) -> ProgramTestContext {
    let mut pt = ProgramTest::new("ozran_launchpad", ID, processor!(entry));
    pt.prefer_bpf(false);
    if with_cpmm {
        let elf = std::fs::read(cache("cpmm_devnet.so")).unwrap();
        pt.add_account(CPMM, Account { lamports: SOL, data: elf, owner: solana_sdk::bpf_loader::id(), executable: true, rent_epoch: 0 });
        let fixtures: Vec<serde_json::Value> = serde_json::from_str(&std::fs::read_to_string(cache("cpmm_devnet_config.json")).unwrap()).unwrap();
        for f in fixtures {
            let data = base64::engine::general_purpose::STANDARD.decode(f["data"].as_str().unwrap()).unwrap();
            pt.add_account(f["address"].as_str().unwrap().parse().unwrap(), Account {
                lamports: f["lamports"].as_u64().unwrap(), data, owner: f["owner"].as_str().unwrap().parse().unwrap(), executable: false, rent_epoch: 0,
            });
        }
    } else {
        // Without the binary, a stand-in account owned by a "CPMM" key so create_curve's owner check passes.
        pt.add_account(CPMM_CONFIG, Account { lamports: SOL, data: vec![0; 236], owner: CPMM, executable: false, rent_epoch: 0 });
    }
    let mut mint = vec![0u8; spl_token::state::Mint::LEN];
    spl_token::state::Mint { mint_authority: None.into(), supply: 0, decimals: 9, is_initialized: true, freeze_authority: None.into() }.pack_into_slice(&mut mint);
    pt.add_account(WSOL, Account { lamports: SOL, data: mint, owner: spl_token::ID, executable: false, rent_epoch: 0 });
    let mut ctx = pt.start_with_context().await;
    set_time(&mut ctx, T0).await;
    ctx
}

/// A 1B-token mint (6 decimals) held by a new creator; `fixed` revokes the mint authority.
async fn new_mint(ctx: &mut ProgramTestContext, creator: &Keypair, fixed: bool) -> Pubkey {
    let mint = Keypair::new();
    let c = creator.pubkey();
    let rent = ctx.banks_client.get_rent().await.unwrap().minimum_balance(spl_token::state::Mint::LEN);
    let mut ixs = vec![
        system_instruction::create_account(&c, &mint.pubkey(), rent, spl_token::state::Mint::LEN as u64, &spl_token::ID),
        spl_token::instruction::initialize_mint2(&spl_token::ID, &mint.pubkey(), &c, None, 6).unwrap(),
        create_ata(&c, &c, &mint.pubkey()),
        spl_token::instruction::mint_to(&spl_token::ID, &mint.pubkey(), &ata(&c, &mint.pubkey()), &c, &[], 1_000_000_000 * TOK).unwrap(),
    ];
    if fixed {
        ixs.push(spl_token::instruction::set_authority(&spl_token::ID, &mint.pubkey(), None, spl_token::instruction::AuthorityType::MintTokens, &c, &[]).unwrap());
    }
    send(ctx, &ixs, &[creator, &mint]).await.unwrap();
    mint.pubkey()
}

async fn env(ctx: &mut ProgramTestContext) -> Env {
    let creator = funded(ctx, 20 * SOL).await;
    let mint = new_mint(ctx, &creator, true).await;
    let treasury = PLATFORM_TREASURY;
    send(ctx, &[system_instruction::transfer(&ctx.payer.pubkey(), &treasury, SOL)], &[]).await.unwrap();
    Env { creator, mint, treasury }
}

const VS0: u64 = 30 * SOL;
const VT0: u64 = 1_073_000_000 * TOK;
const GRAD: u64 = 2 * SOL;
const RESERVE: u64 = 250_000_000;

fn args() -> CreateCurveArgs {
    CreateCurveArgs {
        virtual_sol: VS0, virtual_token: VT0, curve_supply: 100_000_000 * TOK,
        migration_tokens: cm::required_migration_tokens(VS0, VT0, GRAD, RESERVE).unwrap(),
        graduation_sol: GRAD, migration_reserve: RESERVE, platform_fee_bps: 100, creator_fee_bps: 50,
        max_buy_sol: 0, max_sell_tokens: 0, max_wallet_tokens: 0, start_ts: T0, protection_seconds: 0, protection_max_buy_sol: 0,
        protection_no_sell: false, protection_one_buy_per_slot: false, lp_mode: LpMode::Burn, lp_lock_seconds: 0,
    }
}

struct Keys { curve: Pubkey, sol_vault: Pubkey, token_vault: Pubkey }
fn keys(mint: &Pubkey) -> Keys {
    let curve = pda(&[b"curve", mint.as_ref()]);
    Keys { curve, sol_vault: pda(&[b"curve_sol", curve.as_ref()]), token_vault: pda(&[b"curve_tokens", curve.as_ref()]) }
}

fn create_ix(e: &Env, mint: &Pubkey, a: CreateCurveArgs, cpmm: Pubkey) -> Instruction {
    let k = keys(mint);
    Instruction {
        program_id: ID,
        accounts: acc::CreateCurve {
            creator: e.creator.pubkey(), curve: k.curve, mint: *mint, token_vault: k.token_vault, sol_vault: k.sol_vault,
            creator_token_account: ata(&e.creator.pubkey(), mint), platform_treasury: e.treasury, cpmm_program: cpmm, amm_config: CPMM_CONFIG,
            token_program: spl_token::ID, system_program: system_program::ID,
        }.to_account_metas(None),
        data: ix::CreateCurve { args: a }.data(),
    }
}

fn trade_accounts(e: &Env, trader: &Pubkey) -> Vec<solana_sdk::instruction::AccountMeta> {
    let k = keys(&e.mint);
    acc::Trade {
        trader: *trader, curve: k.curve, mint: e.mint, sol_vault: k.sol_vault, token_vault: k.token_vault,
        trader_token_account: ata(trader, &e.mint), position: pda(&[b"position", k.curve.as_ref(), trader.as_ref()]),
        platform_treasury: e.treasury, creator: e.creator.pubkey(), token_program: spl_token::ID,
        associated_token_program: spl_associated_token_account::ID, system_program: system_program::ID,
    }.to_account_metas(None)
}
fn buy_ix(e: &Env, trader: &Pubkey, max_sol: u64, min_out: u64) -> Instruction {
    Instruction { program_id: ID, accounts: trade_accounts(e, trader), data: ix::CurveBuy { max_sol, min_tokens_out: min_out }.data() }
}
fn sell_ix(e: &Env, trader: &Pubkey, tokens_in: u64, min_out: u64) -> Instruction {
    Instruction { program_id: ID, accounts: trade_accounts(e, trader), data: ix::CurveSell { tokens_in, min_sol_out: min_out }.data() }
}

/// Pool creation is compute-heavy (the CPMM program and PDA searches); the app sends it with a raised limit too.
fn cu(limit: u32) -> Instruction {
    let mut data = vec![2u8];
    data.extend_from_slice(&limit.to_le_bytes());
    Instruction { program_id: pubkey!("ComputeBudget111111111111111111111111111111"), accounts: vec![], data }
}

fn canonical_pool(mint: &Pubkey) -> Pubkey {
    let (m0, m1) = if mint.to_bytes() < WSOL.to_bytes() { (*mint, WSOL) } else { (WSOL, *mint) };
    cpda(&[b"pool", CPMM_CONFIG.as_ref(), m0.as_ref(), m1.as_ref()])
}
fn migrate_ix(e: &Env, payer: &Pubkey) -> Instruction { migrate_ix_at(e, payer, &canonical_pool(&e.mint), false) }
/// Migration into a given pool address: the canonical PDA, or a fresh keypair that signs the transaction.
fn migrate_ix_at(e: &Env, payer: &Pubkey, pool: &Pubkey, pool_signs: bool) -> Instruction {
    let k = keys(&e.mint);
    let m = e.mint;
    let (m0, m1) = if m.to_bytes() < WSOL.to_bytes() { (m, WSOL) } else { (WSOL, m) };
    let pool = *pool;
    let lp = cpda(&[b"pool_lp_mint", pool.as_ref()]);
    let mut ix = Instruction {
        program_id: ID,
        accounts: acc::Migrate {
            payer: *payer, curve: k.curve, mint: m, wsol_mint: WSOL, sol_vault: k.sol_vault, token_vault: k.token_vault,
            vault_token_ata: ata(&k.sol_vault, &m), vault_wsol_ata: ata(&k.sol_vault, &WSOL), vault_lp_ata: ata(&k.sol_vault, &lp),
            creator: e.creator.pubkey(), cpmm_program: CPMM, amm_config: CPMM_CONFIG, cpmm_authority: cpda(&[b"vault_and_lp_mint_auth_seed"]),
            pool_state: pool, lp_mint: lp, token_0_vault: cpda(&[b"pool_vault", pool.as_ref(), m0.as_ref()]),
            token_1_vault: cpda(&[b"pool_vault", pool.as_ref(), m1.as_ref()]), create_pool_fee: CPMM_FEE,
            observation_state: cpda(&[b"observation", pool.as_ref()]), token_program: spl_token::ID,
            associated_token_program: spl_associated_token_account::ID, system_program: system_program::ID, rent: sysvar::rent::ID,
        }.to_account_metas(None),
        data: ix::Migrate {}.data(),
    };
    if pool_signs { ix.accounts.iter_mut().filter(|a| a.pubkey == pool).for_each(|a| a.is_signer = true); }
    ix
}

/// Raydium CPMM `initialize` sent directly by someone (not through the launchpad), for the pool-squatting tests.
fn cpmm_initialize_ix(creator: &Pubkey, mint: &Pubkey, pool: &Pubkey, pool_signs: bool, token_amount: u64, sol_amount: u64) -> Instruction {
    let (m0, m1) = if mint.to_bytes() < WSOL.to_bytes() { (*mint, WSOL) } else { (WSOL, *mint) };
    let (a0, a1) = if m0 == *mint { (token_amount, sol_amount) } else { (sol_amount, token_amount) };
    let lp = cpda(&[b"pool_lp_mint", pool.as_ref()]);
    let mut data = vec![175u8, 175, 109, 31, 13, 152, 155, 237];
    data.extend_from_slice(&a0.to_le_bytes());
    data.extend_from_slice(&a1.to_le_bytes());
    data.extend_from_slice(&0u64.to_le_bytes());
    use solana_sdk::instruction::AccountMeta as M;
    Instruction {
        program_id: CPMM,
        accounts: vec![
            M::new(*creator, true), M::new_readonly(CPMM_CONFIG, false), M::new_readonly(cpda(&[b"vault_and_lp_mint_auth_seed"]), false),
            M::new(*pool, pool_signs), M::new_readonly(m0, false), M::new_readonly(m1, false), M::new(lp, false),
            M::new(ata(creator, &m0), false), M::new(ata(creator, &m1), false), M::new(ata(creator, &lp), false),
            M::new(cpda(&[b"pool_vault", pool.as_ref(), m0.as_ref()]), false), M::new(cpda(&[b"pool_vault", pool.as_ref(), m1.as_ref()]), false),
            M::new(CPMM_FEE, false), M::new(cpda(&[b"observation", pool.as_ref()]), false),
            M::new_readonly(spl_token::ID, false), M::new_readonly(spl_token::ID, false), M::new_readonly(spl_token::ID, false),
            M::new_readonly(spl_associated_token_account::ID, false), M::new_readonly(system_program::ID, false), M::new_readonly(sysvar::rent::ID, false),
        ],
        data,
    }
}

// ---------------------------------------------------------------- creation

#[tokio::test]
async fn create_checks_mint_fees_amm_and_deposit() {
    let mut ctx = start(false).await;
    let e = env(&mut ctx).await;

    let loose = new_mint(&mut ctx, &e.creator, false).await;
    assert_eq!(code(send(&mut ctx, &[create_ix(&e, &loose, args(), CPMM)], &[&e.creator]).await), ours(E::MintNotFixed), "mint authority must be revoked");
    let fee = CreateCurveArgs { platform_fee_bps: 101, ..args() };
    assert_eq!(code(send(&mut ctx, &[create_ix(&e, &e.mint, fee, CPMM)], &[&e.creator]).await), ours(E::FeeTooHigh));
    let short = CreateCurveArgs { migration_tokens: args().migration_tokens - 1, ..args() };
    assert_eq!(code(send(&mut ctx, &[create_ix(&e, &e.mint, short, CPMM)], &[&e.creator]).await), ours(E::InvalidCurveParams), "pool deposit too small");
    let unreachable = CreateCurveArgs { curve_supply: TOK, ..args() };
    assert_eq!(code(send(&mut ctx, &[create_ix(&e, &e.mint, unreachable, CPMM)], &[&e.creator]).await), ours(E::InvalidCurveParams), "threshold beyond supply");
    let lock = CreateCurveArgs { lp_mode: LpMode::Lock, lp_lock_seconds: 60, ..args() };
    assert_eq!(code(send(&mut ctx, &[create_ix(&e, &e.mint, lock, CPMM)], &[&e.creator]).await), ours(E::InvalidCurveParams), "LP lock under a day");
    assert_eq!(code(send(&mut ctx, &[create_ix(&e, &e.mint, args(), Pubkey::new_unique())], &[&e.creator]).await), ours(E::WrongAmm));
    // LP-2: a creator with their own client cannot send the platform fee anywhere else, not even to themselves.
    for other in [e.creator.pubkey(), Pubkey::new_unique()] {
        let mine = Env { creator: e.creator.insecure_clone(), mint: e.mint, treasury: other };
        assert_eq!(code(send(&mut ctx, &[create_ix(&mine, &e.mint, args(), CPMM)], &[&e.creator]).await), ours(E::WrongTreasury));
    }

    send(&mut ctx, &[create_ix(&e, &e.mint, args(), CPMM)], &[&e.creator]).await.unwrap();
    let k = keys(&e.mint);
    let c: Curve = fetch(&mut ctx, &k.curve).await;
    assert_eq!(c.status, CurveStatus::Trading);
    assert_eq!(tokens(&mut ctx, &k.token_vault).await, args().curve_supply + args().migration_tokens);
    let rent = ctx.banks_client.get_rent().await.unwrap().minimum_balance(0);
    assert_eq!(lamports(&mut ctx, &k.sol_vault).await, rent);
    // One curve per mint.
    assert!(send(&mut ctx, &[create_ix(&e, &e.mint, args(), CPMM)], &[&e.creator]).await.is_err());
}

// ---------------------------------------------------------------- trading

#[tokio::test]
async fn buy_and_sell_move_exact_amounts_and_fees() {
    let mut ctx = start(false).await;
    let e = env(&mut ctx).await;
    send(&mut ctx, &[create_ix(&e, &e.mint, args(), CPMM)], &[&e.creator]).await.unwrap();
    let k = keys(&e.mint);
    let alice = funded(&mut ctx, 5 * SOL).await;
    let a = alice.pubkey();

    let c: Curve = fetch(&mut ctx, &k.curve).await;
    let q = cm::quote_buy(c.reserves(), SOL / 2, 100, 50, GRAD).unwrap();
    assert_eq!(code(send(&mut ctx, &[buy_ix(&e, &a, SOL / 2, q.tokens_out + 1)], &[&alice]).await), ours(E::Slippage), "min out above quote");

    let (t0, c0, a0) = (lamports(&mut ctx, &e.treasury).await, lamports(&mut ctx, &e.creator.pubkey()).await, lamports(&mut ctx, &a).await);
    send(&mut ctx, &[buy_ix(&e, &a, SOL / 2, q.tokens_out)], &[&alice]).await.unwrap();
    assert_eq!(tokens(&mut ctx, &ata(&a, &e.mint)).await, q.tokens_out);
    assert_eq!(lamports(&mut ctx, &e.treasury).await - t0, q.platform_fee);
    assert_eq!(lamports(&mut ctx, &e.creator.pubkey()).await - c0, q.creator_fee);
    assert!(a0 - lamports(&mut ctx, &a).await >= q.total_cost, "paid at least the quote (plus rent for new accounts)");
    let rent = ctx.banks_client.get_rent().await.unwrap().minimum_balance(0);
    assert_eq!(lamports(&mut ctx, &k.sol_vault).await, rent + q.sol_in, "vault = rent + real SOL");
    let c: Curve = fetch(&mut ctx, &k.curve).await;
    assert_eq!(c.reserves(), q.after);

    let half = q.tokens_out / 2;
    let s = cm::quote_sell(c.reserves(), half, 100, 50).unwrap();
    assert_eq!(code(send(&mut ctx, &[sell_ix(&e, &a, half, s.sol_out_net + 1)], &[&alice]).await), ours(E::Slippage));
    let a1 = lamports(&mut ctx, &a).await;
    send(&mut ctx, &[sell_ix(&e, &a, half, s.sol_out_net)], &[&alice]).await.unwrap();
    assert_eq!(lamports(&mut ctx, &a).await - a1, s.sol_out_net);
    assert_eq!(lamports(&mut ctx, &k.sol_vault).await, rent + s.after.real_sol);
    // Selling more than the wallet holds fails in the token program; a round trip never profits.
    assert!(send(&mut ctx, &[sell_ix(&e, &a, q.tokens_out, 0)], &[&alice]).await.is_err());
    assert!(s.sol_out_net * 2 < q.total_cost);
    // Someone who never bought cannot drain SOL by selling tokens they do not have.
    let mallory = funded(&mut ctx, SOL).await;
    assert!(send(&mut ctx, &[sell_ix(&e, &mallory.pubkey(), 1_000 * TOK, 0)], &[&mallory]).await.is_err());
}

#[tokio::test]
async fn an_emptied_creator_wallet_cannot_block_trading() {
    let mut ctx = start(false).await;
    let e = env(&mut ctx).await;
    send(&mut ctx, &[create_ix(&e, &e.mint, args(), CPMM)], &[&e.creator]).await.unwrap();
    let k = keys(&e.mint);
    // The creator moves every lamport away: the account no longer exists, so a fee below the rent-exempt minimum
    // could not be paid to it.
    let all = lamports(&mut ctx, &e.creator.pubkey()).await;
    let sink = Pubkey::new_unique();
    let bh = ctx.banks_client.get_new_latest_blockhash(&ctx.last_blockhash).await.unwrap();
    ctx.last_blockhash = bh;
    let tx = Transaction::new_signed_with_payer(&[system_instruction::transfer(&e.creator.pubkey(), &sink, all)], Some(&ctx.payer.pubkey()), &[&ctx.payer, &e.creator], bh);
    ctx.banks_client.process_transaction(tx).await.unwrap();
    assert_eq!(lamports(&mut ctx, &e.creator.pubkey()).await, 0);

    let bob = funded(&mut ctx, 2 * SOL).await;
    let b = bob.pubkey();
    let rent = ctx.banks_client.get_rent().await.unwrap().minimum_balance(0);
    let c: Curve = fetch(&mut ctx, &k.curve).await;
    let q = cm::quote_buy(c.reserves(), SOL / 100, 100, 50, GRAD).unwrap();
    assert!(q.creator_fee > 0 && q.creator_fee < rent, "fee {} below rent {}", q.creator_fee, rent);
    send(&mut ctx, &[buy_ix(&e, &b, SOL / 100, q.tokens_out)], &[&bob]).await.unwrap();
    assert_eq!(lamports(&mut ctx, &e.creator.pubkey()).await, 0, "nothing sent to the missing account");
    assert_eq!(lamports(&mut ctx, &k.sol_vault).await, rent + q.sol_in + q.creator_fee, "the creator fee waits in the vault");
    let c: Curve = fetch(&mut ctx, &k.curve).await;
    assert_eq!(c.real_sol, q.sol_in, "kept fees are not counted as curve SOL");

    let s = cm::quote_sell(c.reserves(), q.tokens_out / 2, 100, 50).unwrap();
    send(&mut ctx, &[sell_ix(&e, &b, q.tokens_out / 2, s.sol_out_net)], &[&bob]).await.unwrap();
    assert_eq!(lamports(&mut ctx, &k.sol_vault).await, rent + s.after.real_sol + q.creator_fee + s.creator_fee);
}

#[tokio::test]
async fn launch_protection_limits_are_enforced() {
    let mut ctx = start(false).await;
    let e = env(&mut ctx).await;
    let a = CreateCurveArgs {
        start_ts: T0 + 10, protection_seconds: 60, protection_max_buy_sol: 3 * SOL / 10, protection_no_sell: true,
        protection_one_buy_per_slot: true, max_buy_sol: SOL, max_sell_tokens: 1_000_000 * TOK, max_wallet_tokens: 30_000_000 * TOK, ..args()
    };
    send(&mut ctx, &[create_ix(&e, &e.mint, a, CPMM)], &[&e.creator]).await.unwrap();
    let bob = funded(&mut ctx, 5 * SOL).await;
    let b = bob.pubkey();

    assert_eq!(code(send(&mut ctx, &[buy_ix(&e, &b, SOL / 10, 0)], &[&bob]).await), ours(E::TradingNotStarted));
    set_time(&mut ctx, T0 + 10).await;
    send(&mut ctx, &[buy_ix(&e, &b, SOL / 5, 0)], &[&bob]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[buy_ix(&e, &b, SOL / 20, 1)], &[&bob]).await), ours(E::OneBuyPerSlot));
    next_slot(&mut ctx).await;
    assert_eq!(code(send(&mut ctx, &[buy_ix(&e, &b, SOL / 5, 0)], &[&bob]).await), ours(E::ProtectionWalletLimit), "0.2 + 0.2 > 0.3 SOL");
    assert_eq!(code(send(&mut ctx, &[sell_ix(&e, &b, TOK, 0)], &[&bob]).await), ours(E::SellLocked));

    set_time(&mut ctx, T0 + 71).await;
    next_slot(&mut ctx).await;
    assert_eq!(code(send(&mut ctx, &[buy_ix(&e, &b, 3 * SOL / 2, 0)], &[&bob]).await), ours(E::MaxBuyExceeded));
    assert_eq!(code(send(&mut ctx, &[buy_ix(&e, &b, SOL, 0)], &[&bob]).await), ours(E::MaxWalletExceeded), "would hold more than 30M");
    send(&mut ctx, &[buy_ix(&e, &b, SOL / 5, 0)], &[&bob]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[sell_ix(&e, &b, 1_000_001 * TOK, 0)], &[&bob]).await), ours(E::MaxSellExceeded));
    send(&mut ctx, &[sell_ix(&e, &b, 1_000_000 * TOK, 0)], &[&bob]).await.unwrap();
}

// ---------------------------------------------------------------- graduation and migration (real CPMM)

async fn graduate(ctx: &mut ProgramTestContext, e: &Env) {
    let whale = funded(ctx, 10 * SOL).await;
    // 3 SOL of budget, but only 2 SOL fits before the threshold: the buy is cut exactly there.
    send(ctx, &[buy_ix(e, &whale.pubkey(), 3 * SOL, 0)], &[&whale]).await.unwrap();
    let c: Curve = fetch(ctx, &keys(&e.mint).curve).await;
    assert_eq!(c.status, CurveStatus::Graduated);
    assert_eq!(c.real_sol, GRAD);
    assert_eq!(code(send(ctx, &[buy_ix(e, &whale.pubkey(), SOL / 10, 0)], &[&whale]).await), ours(E::NotTrading));
    assert_eq!(code(send(ctx, &[sell_ix(e, &whale.pubkey(), TOK, 0)], &[&whale]).await), ours(E::NotTrading));
}

#[tokio::test]
async fn graduates_and_migrates_into_a_real_cpmm_pool_with_lp_burned() {
    if !cpmm_ready() { return; }
    let mut ctx = start(true).await;
    let e = env(&mut ctx).await;
    send(&mut ctx, &[create_ix(&e, &e.mint, args(), CPMM)], &[&e.creator]).await.unwrap();
    let k = keys(&e.mint);
    let early = funded(&mut ctx, 2 * SOL).await;
    assert_eq!(code(send(&mut ctx, &[migrate_ix(&e, &early.pubkey())], &[&early]).await), ours(E::NotGraduated));
    send(&mut ctx, &[buy_ix(&e, &early.pubkey(), SOL / 2, 0)], &[&early]).await.unwrap();
    graduate(&mut ctx, &e).await;

    let before: Curve = fetch(&mut ctx, &k.curve).await;
    let expected_pool_tokens = cm::pool_tokens(before.vs, before.vt, before.real_sol, RESERVE).unwrap();
    let supply0 = supply(&mut ctx, &e.mint).await;
    let creator0 = lamports(&mut ctx, &e.creator.pubkey()).await;
    let anyone = funded(&mut ctx, SOL).await;
    send(&mut ctx, &[cu(600_000), migrate_ix(&e, &anyone.pubkey())], &[&anyone]).await.unwrap();

    let c: Curve = fetch(&mut ctx, &k.curve).await;
    assert_eq!(c.status, CurveStatus::Migrated);
    assert_eq!(c.pool_sol, GRAD - RESERVE);
    assert_eq!(c.pool_tokens, expected_pool_tokens);
    let (m0, m1) = if e.mint.to_bytes() < WSOL.to_bytes() { (e.mint, WSOL) } else { (WSOL, e.mint) };
    assert_eq!(c.pool, cpda(&[b"pool", CPMM_CONFIG.as_ref(), m0.as_ref(), m1.as_ref()]));
    assert_eq!(tokens(&mut ctx, &cpda(&[b"pool_vault", c.pool.as_ref(), WSOL.as_ref()])).await, c.pool_sol, "pool holds the SOL");
    assert_eq!(tokens(&mut ctx, &cpda(&[b"pool_vault", c.pool.as_ref(), e.mint.as_ref()])).await, c.pool_tokens, "pool holds the tokens");
    // The pool opens at the curve's final price (within rounding).
    let curve_price = before.vs as f64 / before.vt as f64;
    let pool_price = c.pool_sol as f64 / c.pool_tokens as f64;
    assert!((pool_price / curve_price - 1.0).abs() < 1e-6, "curve {curve_price} pool {pool_price}");
    // Unsold and unneeded tokens were burned, and the vault is empty.
    assert_eq!(supply(&mut ctx, &e.mint).await, supply0 - c.burned_tokens);
    assert_eq!(c.burned_tokens, before.real_token + (before.migration_tokens - c.pool_tokens));
    assert_eq!(tokens(&mut ctx, &k.token_vault).await, 0);
    // LP burned: the program holds none and nobody can withdraw.
    assert!(c.lp_amount > 0);
    assert_eq!(tokens(&mut ctx, &ata(&k.sol_vault, &c.lp_mint)).await, 0);
    // What the pool creation did not use goes back to the creator.
    assert!(lamports(&mut ctx, &e.creator.pubkey()).await > creator0);
    let rent = ctx.banks_client.get_rent().await.unwrap().minimum_balance(0);
    assert_eq!(lamports(&mut ctx, &k.sol_vault).await, rent);
    // Exactly once.
    next_slot(&mut ctx).await;
    assert_eq!(code(send(&mut ctx, &[migrate_ix(&e, &anyone.pubkey())], &[&anyone]).await), ours(E::AlreadyMigrated));
}

/// Anyone holding a few curve tokens can create the canonical CPMM pool (config + both mints) before graduation.
/// Raydium then refuses a second pool at that address, so migration must be able to use a fresh pool address instead,
/// or the graduated curve (no more trading) would hold its SOL and tokens for ever.
#[tokio::test]
async fn a_pool_created_first_by_someone_else_does_not_block_migration() {
    if !cpmm_ready() { return; }
    let mut ctx = start(true).await;
    let e = env(&mut ctx).await;
    send(&mut ctx, &[create_ix(&e, &e.mint, args(), CPMM)], &[&e.creator]).await.unwrap();
    let k = keys(&e.mint);
    // The squatter buys a little, wraps some SOL and opens the canonical pool themselves.
    let squatter = funded(&mut ctx, 3 * SOL).await;
    send(&mut ctx, &[buy_ix(&e, &squatter.pubkey(), SOL / 10, 0)], &[&squatter]).await.unwrap();
    let s = squatter.pubkey();
    let wsol = ata(&s, &WSOL);
    send(&mut ctx, &[
        create_ata(&s, &s, &WSOL),
        system_instruction::transfer(&s, &wsol, SOL / 100),
        spl_token::instruction::sync_native(&spl_token::ID, &wsol).unwrap(),
    ], &[&squatter]).await.unwrap();
    let canonical = canonical_pool(&e.mint);
    send(&mut ctx, &[cu(600_000), cpmm_initialize_ix(&s, &e.mint, &canonical, false, TOK, SOL / 100)], &[&squatter]).await.unwrap();
    assert!(ctx.banks_client.get_account(canonical).await.unwrap().is_some(), "canonical pool now exists");

    graduate(&mut ctx, &e).await;
    let anyone = funded(&mut ctx, SOL).await;
    // The canonical address is taken: Raydium refuses it.
    assert!(send(&mut ctx, &[cu(600_000), migrate_ix(&e, &anyone.pubkey())], &[&anyone]).await.is_err());
    // A fresh address that did not sign is refused by the launchpad itself.
    let fresh = Keypair::new();
    next_slot(&mut ctx).await;
    assert_eq!(
        code(send(&mut ctx, &[cu(600_000), migrate_ix_at(&e, &anyone.pubkey(), &fresh.pubkey(), false)], &[&anyone]).await),
        ours(E::WrongPoolAccounts),
    );
    // Signed by its keypair, the fresh address works and the curve records it.
    next_slot(&mut ctx).await;
    send(&mut ctx, &[cu(600_000), migrate_ix_at(&e, &anyone.pubkey(), &fresh.pubkey(), true)], &[&anyone, &fresh]).await.unwrap();
    let c: Curve = fetch(&mut ctx, &k.curve).await;
    assert_eq!(c.status, CurveStatus::Migrated);
    assert_eq!(c.pool, fresh.pubkey());
    assert_eq!(c.lp_mint, cpda(&[b"pool_lp_mint", fresh.pubkey().as_ref()]));
    assert_eq!(tokens(&mut ctx, &cpda(&[b"pool_vault", c.pool.as_ref(), WSOL.as_ref()])).await, c.pool_sol, "the new pool holds the SOL");
    assert_eq!(tokens(&mut ctx, &cpda(&[b"pool_vault", c.pool.as_ref(), e.mint.as_ref()])).await, c.pool_tokens, "and the tokens");
    assert_eq!(tokens(&mut ctx, &k.token_vault).await, 0);
}

/// Tokens sent to the SOL vault's token account before migration would leave it with a balance it cannot close.
#[tokio::test]
async fn tokens_sent_to_the_migration_account_first_do_not_block_migration() {
    if !cpmm_ready() { return; }
    let mut ctx = start(true).await;
    let e = env(&mut ctx).await;
    send(&mut ctx, &[create_ix(&e, &e.mint, args(), CPMM)], &[&e.creator]).await.unwrap();
    let k = keys(&e.mint);
    let griefer = funded(&mut ctx, 2 * SOL).await;
    send(&mut ctx, &[buy_ix(&e, &griefer.pubkey(), SOL / 10, 0)], &[&griefer]).await.unwrap();
    let g = griefer.pubkey();
    let target = ata(&k.sol_vault, &e.mint);
    send(&mut ctx, &[
        create_ata(&g, &k.sol_vault, &e.mint),
        spl_token::instruction::transfer(&spl_token::ID, &ata(&g, &e.mint), &target, &g, &[], 7).unwrap(),
    ], &[&griefer]).await.unwrap();
    assert_eq!(tokens(&mut ctx, &target).await, 7);

    graduate(&mut ctx, &e).await;
    let before: Curve = fetch(&mut ctx, &k.curve).await;
    let supply0 = supply(&mut ctx, &e.mint).await;
    let anyone = funded(&mut ctx, SOL).await;
    send(&mut ctx, &[cu(600_000), migrate_ix(&e, &anyone.pubkey())], &[&anyone]).await.unwrap();
    let c: Curve = fetch(&mut ctx, &k.curve).await;
    assert_eq!(c.status, CurveStatus::Migrated);
    assert_eq!(c.pool_tokens, cm::pool_tokens(before.vs, before.vt, before.real_sol, RESERVE).unwrap(), "the gift does not change the pool");
    // The 7 extra tokens were burned with the rest (and counted), and the helper account is closed.
    assert_eq!(c.burned_tokens, before.real_token + (before.migration_tokens - c.pool_tokens) + 7);
    assert_eq!(supply(&mut ctx, &e.mint).await, supply0 - c.burned_tokens);
    assert!(ctx.banks_client.get_account(target).await.unwrap().is_none());
}

#[tokio::test]
async fn locked_lp_is_released_only_to_the_creator_after_the_lock() {
    if !cpmm_ready() { return; }
    let mut ctx = start(true).await;
    let e = env(&mut ctx).await;
    let a = CreateCurveArgs { lp_mode: LpMode::Lock, lp_lock_seconds: 86_400, ..args() };
    send(&mut ctx, &[create_ix(&e, &e.mint, a, CPMM)], &[&e.creator]).await.unwrap();
    graduate(&mut ctx, &e).await;
    let payer = funded(&mut ctx, SOL).await;
    send(&mut ctx, &[cu(600_000), migrate_ix(&e, &payer.pubkey())], &[&payer]).await.unwrap();
    let k = keys(&e.mint);
    let c: Curve = fetch(&mut ctx, &k.curve).await;
    let vault_lp = ata(&k.sol_vault, &c.lp_mint);
    assert_eq!(tokens(&mut ctx, &vault_lp).await, c.lp_amount, "LP held by the program");
    assert_eq!(c.lp_unlock_ts, T0 + 86_400);

    let withdraw = |who: &Pubkey| Instruction {
        program_id: ID,
        accounts: acc::WithdrawLp {
            creator: *who, curve: k.curve, lp_mint: c.lp_mint, sol_vault: k.sol_vault, vault_lp_ata: vault_lp,
            creator_lp_account: ata(who, &c.lp_mint), token_program: spl_token::ID,
            associated_token_program: spl_associated_token_account::ID, system_program: system_program::ID,
        }.to_account_metas(None),
        data: ix::WithdrawLp {}.data(),
    };
    assert_eq!(code(send(&mut ctx, &[withdraw(&e.creator.pubkey())], &[&e.creator]).await), ours(E::StillLocked));
    set_time(&mut ctx, T0 + 86_400).await;
    let mallory = funded(&mut ctx, SOL).await;
    assert_eq!(code(send(&mut ctx, &[withdraw(&mallory.pubkey())], &[&mallory]).await), Some(u32::from(LaunchpadError::Unauthorized)));
    send(&mut ctx, &[withdraw(&e.creator.pubkey())], &[&e.creator]).await.unwrap();
    assert_eq!(tokens(&mut ctx, &ata(&e.creator.pubkey(), &c.lp_mint)).await, c.lp_amount);
    next_slot(&mut ctx).await;
    assert_eq!(code(send(&mut ctx, &[withdraw(&e.creator.pubkey())], &[&e.creator]).await), ours(E::NothingToClaim));
}

// ---------------------------------------------------------------- locks and vesting

fn lock_ix(funder: &Pubkey, mint: &Pubkey, a: CreateLockArgs) -> Instruction {
    let lock = pda(&[b"lock", funder.as_ref(), mint.as_ref(), &a.lock_id.to_le_bytes()]);
    Instruction {
        program_id: ID,
        accounts: acc::CreateLock {
            funder: *funder, lock, mint: *mint, vault: pda(&[b"lock_vault", lock.as_ref()]), funder_token_account: ata(funder, mint),
            token_program: spl_token::ID, system_program: system_program::ID,
        }.to_account_metas(None),
        data: ix::CreateLock { args: a }.data(),
    }
}
fn claim_ix(lock: &Pubkey, mint: &Pubkey, who: &Pubkey) -> Instruction {
    Instruction {
        program_id: ID,
        accounts: acc::ClaimLock {
            beneficiary: *who, lock: *lock, mint: *mint, vault: pda(&[b"lock_vault", lock.as_ref()]), beneficiary_token_account: ata(who, mint),
            token_program: spl_token::ID, associated_token_program: spl_associated_token_account::ID, system_program: system_program::ID,
        }.to_account_metas(None),
        data: ix::ClaimLock {}.data(),
    }
}

#[tokio::test]
async fn vesting_releases_on_schedule_to_the_beneficiary_only() {
    let mut ctx = start(false).await;
    let e = env(&mut ctx).await;
    let team = funded(&mut ctx, SOL).await;
    let f = e.creator.pubkey();
    let linear = CreateLockArgs {
        lock_id: 1, category: LockCategory::Team, beneficiary: team.pubkey(), total: 1_000 * TOK,
        start_ts: T0, cliff_ts: T0 + 100, end_ts: T0 + 1_000, tranches: vec![],
    };
    let bad = CreateLockArgs { cliff_ts: T0 + 2_000, ..linear.clone() };
    assert_eq!(code(send(&mut ctx, &[lock_ix(&f, &e.mint, bad)], &[&e.creator]).await), ours(E::InvalidSchedule), "cliff after end");
    send(&mut ctx, &[lock_ix(&f, &e.mint, linear)], &[&e.creator]).await.unwrap();
    let lock = pda(&[b"lock", f.as_ref(), e.mint.as_ref(), &1u64.to_le_bytes()]);
    assert_eq!(tokens(&mut ctx, &pda(&[b"lock_vault", lock.as_ref()])).await, 1_000 * TOK);

    assert_eq!(code(send(&mut ctx, &[claim_ix(&lock, &e.mint, &team.pubkey())], &[&team]).await), ours(E::NothingToClaim), "before the cliff");
    set_time(&mut ctx, T0 + 500).await;
    let mallory = funded(&mut ctx, SOL).await;
    assert_eq!(code(send(&mut ctx, &[claim_ix(&lock, &e.mint, &mallory.pubkey())], &[&mallory]).await), ours(E::NotBeneficiary));
    // The funder cannot take the tokens back either.
    assert_eq!(code(send(&mut ctx, &[claim_ix(&lock, &e.mint, &f)], &[&e.creator]).await), ours(E::NotBeneficiary));
    send(&mut ctx, &[claim_ix(&lock, &e.mint, &team.pubkey())], &[&team]).await.unwrap();
    assert_eq!(tokens(&mut ctx, &ata(&team.pubkey(), &e.mint)).await, 500 * TOK);
    set_time(&mut ctx, T0 + 5_000).await;
    send(&mut ctx, &[claim_ix(&lock, &e.mint, &team.pubkey())], &[&team]).await.unwrap();
    assert_eq!(tokens(&mut ctx, &ata(&team.pubkey(), &e.mint)).await, 1_000 * TOK);
    let l: TokenLock = fetch(&mut ctx, &lock).await;
    assert_eq!(l.claimed, l.total);
}

#[tokio::test]
async fn tranche_schedule_and_its_validation() {
    let mut ctx = start(false).await;
    let e = env(&mut ctx).await;
    let inv = funded(&mut ctx, SOL).await;
    let f = e.creator.pubkey();
    let base = CreateLockArgs {
        lock_id: 7, category: LockCategory::Investor, beneficiary: inv.pubkey(), total: 600 * TOK, start_ts: 0, cliff_ts: 0, end_ts: 0,
        tranches: vec![(T0 + 10, 100 * TOK), (T0 + 20, 200 * TOK), (T0 + 30, 300 * TOK)],
    };
    let wrong_sum = CreateLockArgs { total: 601 * TOK, ..base.clone() };
    assert_eq!(code(send(&mut ctx, &[lock_ix(&f, &e.mint, wrong_sum)], &[&e.creator]).await), ours(E::InvalidSchedule));
    let unordered = CreateLockArgs { tranches: vec![(T0 + 20, 300 * TOK), (T0 + 10, 300 * TOK)], ..base.clone() };
    assert_eq!(code(send(&mut ctx, &[lock_ix(&f, &e.mint, unordered)], &[&e.creator]).await), ours(E::InvalidSchedule));
    send(&mut ctx, &[lock_ix(&f, &e.mint, base)], &[&e.creator]).await.unwrap();
    let lock = pda(&[b"lock", f.as_ref(), e.mint.as_ref(), &7u64.to_le_bytes()]);
    set_time(&mut ctx, T0 + 20).await;
    send(&mut ctx, &[claim_ix(&lock, &e.mint, &inv.pubkey())], &[&inv]).await.unwrap();
    assert_eq!(tokens(&mut ctx, &ata(&inv.pubkey(), &e.mint)).await, 300 * TOK);
    next_slot(&mut ctx).await;
    assert_eq!(code(send(&mut ctx, &[claim_ix(&lock, &e.mint, &inv.pubkey())], &[&inv]).await), ours(E::NothingToClaim), "no double claim");
}
