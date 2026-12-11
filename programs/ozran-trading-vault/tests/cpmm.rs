//! Stage S2 tests: automated buys through a REAL Raydium CPMM pool (the devnet program binary from
//! scripts/fetch-programs.ts, in .cache/). The vault program runs natively and calls the CPMM binary by CPI.
//! Skipped (with a message) when the binaries are absent.
#![allow(deprecated)]

use anchor_lang::{solana_program::program_pack::Pack, AccountDeserialize, InstructionData, ToAccountMetas};
use anchor_spl::associated_token::{get_associated_token_address, spl_associated_token_account};
use anchor_spl::token::spl_token;
use base64::Engine;
use ozran_trading_vault::errors::VaultError as E;
use ozran_trading_vault::state::*;
use ozran_trading_vault::{accounts as acc, instruction as ix, BuyArgs, SellArgs, ID};
use solana_program_test::{processor, BanksClientError, ProgramTest, ProgramTestBanksClientExt, ProgramTestContext};
use solana_sdk::{
    account::Account, account_info::AccountInfo, clock::Clock, entrypoint::ProgramResult, instruction::AccountMeta,
    instruction::Instruction, instruction::InstructionError, pubkey, pubkey::Pubkey, signature::Keypair, signer::Signer,
    system_instruction, system_program, sysvar, transaction::Transaction, transaction::TransactionError,
};
use std::path::PathBuf;

fn entry<'a, 'b, 'c>(program_id: &'a Pubkey, accounts: &'b [AccountInfo<'c>], data: &[u8]) -> ProgramResult {
    let accounts: &'c [AccountInfo<'c>] = unsafe { std::mem::transmute(accounts) };
    ozran_trading_vault::entry(program_id, accounts, data)
}
fn code(r: Result<(), BanksClientError>) -> Option<u32> {
    match r {
        Err(BanksClientError::TransactionError(TransactionError::InstructionError(_, InstructionError::Custom(c)))) => Some(c),
        Err(BanksClientError::SimulationError { err: TransactionError::InstructionError(_, InstructionError::Custom(c)), .. }) => Some(c),
        _ => None,
    }
}
fn ours(e: E) -> Option<u32> { Some(u32::from(e)) }
const ACCOUNT_ALREADY_IN_USE: u32 = 0; // System program "account already in use" (receipt init on replay)

const T0: i64 = 1_800_000_000;
const SOL: u64 = 1_000_000_000;
const CPMM: Pubkey = pubkey!("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb");
const CPMM_CONFIG: Pubkey = pubkey!("5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy");
const CPMM_FEE: Pubkey = pubkey!("3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy");
const WSOL: Pubkey = spl_token::native_mint::ID;
const DISC_INIT: [u8; 8] = [175, 175, 109, 31, 13, 152, 155, 237];
const DISC_SWAP: [u8; 8] = [143, 190, 90, 218, 196, 30, 51, 222];

fn cache(f: &str) -> PathBuf { PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../.cache").join(f) }
fn ready() -> bool {
    let ok = cache("cpmm_devnet.so").exists() && cache("cpmm_devnet_config.json").exists();
    if !ok { eprintln!("SKIPPED: run `npx tsx scripts/fetch-programs.ts` to fetch the CPMM binary"); }
    ok
}

fn cpda(seeds: &[&[u8]]) -> Pubkey { Pubkey::find_program_address(seeds, &CPMM).0 }
fn cpmm_auth() -> Pubkey { cpda(&[b"vault_and_lp_mint_auth_seed"]) }

struct Pool { address: Pubkey, observation: Pubkey }
impl Pool {
    fn vault(&self, m: &Pubkey) -> Pubkey { cpda(&[b"pool_vault", self.address.as_ref(), m.as_ref()]) }
}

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
async fn funded(ctx: &mut ProgramTestContext, lamports: u64) -> Keypair {
    let k = Keypair::new();
    send(ctx, &[system_instruction::transfer(&ctx.payer.pubkey(), &k.pubkey(), lamports)], &[]).await.unwrap();
    k
}
fn create_ata(payer: &Pubkey, owner: &Pubkey, mint: &Pubkey) -> Instruction {
    spl_associated_token_account::instruction::create_associated_token_account_idempotent(payer, owner, mint, &spl_token::ID)
}
async fn balance(ctx: &mut ProgramTestContext, a: &Pubkey) -> u64 {
    match ctx.banks_client.get_account(*a).await.unwrap() {
        Some(x) => spl_token::state::Account::unpack(&x.data).map(|t| t.amount).unwrap_or(0),
        None => 0,
    }
}
async fn fetch<T: AccountDeserialize>(ctx: &mut ProgramTestContext, key: &Pubkey) -> T {
    let a = ctx.banks_client.get_account(*key).await.unwrap().unwrap();
    T::try_deserialize(&mut a.data.as_slice()).unwrap()
}
fn wrap(from: &Pubkey, to_owner: &Pubkey, lamports: u64) -> Vec<Instruction> {
    let a = get_associated_token_address(to_owner, &WSOL);
    vec![create_ata(from, to_owner, &WSOL), system_instruction::transfer(from, &a, lamports), spl_token::instruction::sync_native(&spl_token::ID, &a).unwrap()]
}

/// A token with no mint/freeze authority and a 10 SOL / 500,000 token CPMM pool for it.
async fn new_token_and_pool(ctx: &mut ProgramTestContext, creator: &Keypair, mint_authority_left: bool) -> (Pubkey, Pool) {
    let mint = Keypair::new();
    let c = creator.pubkey();
    let rent = ctx.banks_client.get_rent().await.unwrap().minimum_balance(spl_token::state::Mint::LEN);
    let mut ixs = vec![
        system_instruction::create_account(&c, &mint.pubkey(), rent, spl_token::state::Mint::LEN as u64, &spl_token::ID),
        spl_token::instruction::initialize_mint2(&spl_token::ID, &mint.pubkey(), &c, None, 6).unwrap(),
        create_ata(&c, &c, &mint.pubkey()),
        spl_token::instruction::mint_to(&spl_token::ID, &mint.pubkey(), &get_associated_token_address(&c, &mint.pubkey()), &c, &[], 1_000_000_000_000).unwrap(),
    ];
    if !mint_authority_left {
        ixs.push(spl_token::instruction::set_authority(&spl_token::ID, &mint.pubkey(), None, spl_token::instruction::AuthorityType::MintTokens, &c, &[]).unwrap());
    }
    send(ctx, &ixs, &[creator, &mint]).await.unwrap();
    let m = mint.pubkey();
    let (mint0, mint1) = if WSOL.to_bytes() < m.to_bytes() { (WSOL, m) } else { (m, WSOL) };
    let address = cpda(&[b"pool", CPMM_CONFIG.as_ref(), mint0.as_ref(), mint1.as_ref()]);
    let pool = Pool { address, observation: cpda(&[b"observation", address.as_ref()]) };
    let lp = cpda(&[b"pool_lp_mint", address.as_ref()]);
    let ata = |x: &Pubkey| get_associated_token_address(&c, x);
    let (sol, tok) = (10 * SOL, 500_000_000_000u64);
    let (a0, a1) = if mint0 == WSOL { (sol, tok) } else { (tok, sol) };
    let mut data = DISC_INIT.to_vec();
    for v in [a0, a1, 0u64] { data.extend_from_slice(&v.to_le_bytes()); }
    let init = Instruction {
        program_id: CPMM,
        accounts: vec![
            AccountMeta::new(c, true), AccountMeta::new_readonly(CPMM_CONFIG, false), AccountMeta::new_readonly(cpmm_auth(), false),
            AccountMeta::new(address, false), AccountMeta::new_readonly(mint0, false), AccountMeta::new_readonly(mint1, false),
            AccountMeta::new(lp, false), AccountMeta::new(ata(&mint0), false), AccountMeta::new(ata(&mint1), false),
            AccountMeta::new(ata(&lp), false), AccountMeta::new(pool.vault(&mint0), false), AccountMeta::new(pool.vault(&mint1), false),
            AccountMeta::new(CPMM_FEE, false), AccountMeta::new(pool.observation, false),
            AccountMeta::new_readonly(spl_token::ID, false), AccountMeta::new_readonly(spl_token::ID, false),
            AccountMeta::new_readonly(spl_token::ID, false), AccountMeta::new_readonly(spl_associated_token_account::ID, false),
            AccountMeta::new_readonly(system_program::ID, false), AccountMeta::new_readonly(sysvar::rent::ID, false),
        ],
        data,
    };
    let mut ixs = wrap(&c, &c, sol);
    ixs.push(init);
    send(ctx, &ixs, &[creator]).await.unwrap();
    (m, pool)
}

/// The CPMM swap accounts for `owner` buying `mint` with WSOL (remaining accounts of execute_buy, in order).
fn swap_accounts(owner: &Pubkey, pool: &Pool, mint: &Pubkey, out_override: Option<Pubkey>) -> Vec<AccountMeta> {
    let (input, output) = (get_associated_token_address(owner, &WSOL), out_override.unwrap_or(get_associated_token_address(owner, mint)));
    vec![
        AccountMeta::new_readonly(*owner, false), AccountMeta::new_readonly(cpmm_auth(), false), AccountMeta::new_readonly(CPMM_CONFIG, false),
        AccountMeta::new(pool.address, false), AccountMeta::new(input, false), AccountMeta::new(output, false),
        AccountMeta::new(pool.vault(&WSOL), false), AccountMeta::new(pool.vault(mint), false),
        AccountMeta::new_readonly(spl_token::ID, false), AccountMeta::new_readonly(spl_token::ID, false),
        AccountMeta::new_readonly(WSOL, false), AccountMeta::new_readonly(*mint, false), AccountMeta::new(pool.observation, false),
    ]
}
fn swap_data(amount_in: u64, min_out: u64) -> Vec<u8> {
    let mut d = DISC_SWAP.to_vec();
    d.extend_from_slice(&amount_in.to_le_bytes());
    d.extend_from_slice(&min_out.to_le_bytes());
    d
}

struct Env { owner: Keypair, exec: Keypair, admin: Keypair, config: Pubkey, vault: Pubkey, mint: Pubkey, pool: Pool, creator: Keypair, treasury: Pubkey }

fn config_pda(admin: &Pubkey) -> Pubkey { Pubkey::find_program_address(&[CONFIG_SEED, admin.as_ref()], &ID).0 }
fn vault_pda(config: &Pubkey, owner: &Pubkey) -> Pubkey { Pubkey::find_program_address(&[VAULT_SEED, config.as_ref(), owner.as_ref()], &ID).0 }
fn receipt_pda(vault: &Pubkey, signal: &[u8; 32]) -> Pubkey { Pubkey::find_program_address(&[RECEIPT_SEED, vault.as_ref(), signal], &ID).0 }
fn position_pda(vault: &Pubkey, mint: &Pubkey) -> Pubkey { Pubkey::find_program_address(&[POSITION_SEED, vault.as_ref(), mint.as_ref()], &ID).0 }
fn fee_pda(config: &Pubkey) -> Pubkey { Pubkey::find_program_address(&[FEE_SEED, config.as_ref()], &ID).0 }
fn terms_pda(vault: &Pubkey) -> Pubkey { Pubkey::find_program_address(&[TERMS_SEED, vault.as_ref()], &ID).0 }

fn set_fee_ix(admin: &Pubkey, config: &Pubkey, treasury: Pubkey, fee_bps: u16) -> Instruction {
    Instruction { program_id: ID, accounts: acc::SetFee { admin: *admin, config: *config, fee_config: fee_pda(config), system_program: system_program::ID }.to_account_metas(None),
        data: ix::SetFee { treasury, fee_bps }.data() }
}
fn set_terms_ix(owner: &Pubkey, vault: &Pubkey, max_fee_bps: u16, exit_floor_bps: u32) -> Instruction {
    Instruction { program_id: ID, accounts: acc::SetTerms { owner: *owner, vault: *vault, terms: terms_pda(vault), system_program: system_program::ID }.to_account_metas(None),
        data: ix::SetTerms { max_fee_bps, exit_floor_bps }.data() }
}

fn policy(now: i64) -> Policy {
    Policy { max_buy: SOL / 10, daily_buy_cap: 3 * SOL / 10, daily_sell_count: 5, expires_at: now + 7 * 86_400, allow_sells: true,
        sell_floor_bps: 0, mint_rules: RULE_NO_FREEZE_AUTHORITY | RULE_NO_MINT_AUTHORITY }
}

async fn setup() -> (ProgramTestContext, Env) {
    let mut pt = ProgramTest::new("ozran_trading_vault", ID, processor!(entry));
    pt.prefer_bpf(false);
    let elf = std::fs::read(cache("cpmm_devnet.so")).unwrap();
    pt.add_account(CPMM, Account { lamports: SOL, data: elf, owner: solana_sdk::bpf_loader::id(), executable: true, rent_epoch: 0 });
    let fixtures: Vec<serde_json::Value> = serde_json::from_str(&std::fs::read_to_string(cache("cpmm_devnet_config.json")).unwrap()).unwrap();
    for f in fixtures {
        let data = base64::engine::general_purpose::STANDARD.decode(f["data"].as_str().unwrap()).unwrap();
        pt.add_account(f["address"].as_str().unwrap().parse().unwrap(), Account {
            lamports: f["lamports"].as_u64().unwrap(), data, owner: f["owner"].as_str().unwrap().parse().unwrap(), executable: false, rent_epoch: 0,
        });
    }
    let mut mint = vec![0u8; spl_token::state::Mint::LEN];
    spl_token::state::Mint { mint_authority: None.into(), supply: 0, decimals: 9, is_initialized: true, freeze_authority: None.into() }.pack_into_slice(&mut mint);
    pt.add_account(WSOL, Account { lamports: SOL, data: mint, owner: spl_token::ID, executable: false, rent_epoch: 0 });
    let mut ctx = pt.start_with_context().await;
    set_time(&mut ctx, T0).await;

    let creator = funded(&mut ctx, 50 * SOL).await;
    let (mint, pool) = new_token_and_pool(&mut ctx, &creator, false).await;
    ctx.warp_to_slot(100).unwrap();
    set_time(&mut ctx, T0 + 60).await;

    let (admin, owner, exec) = (funded(&mut ctx, 2 * SOL).await, funded(&mut ctx, 10 * SOL).await, funded(&mut ctx, 2 * SOL).await);
    let config = config_pda(&admin.pubkey());
    let init = Instruction {
        program_id: ID,
        accounts: acc::InitConfig { admin: admin.pubkey(), config, system_program: system_program::ID }.to_account_metas(None),
        data: ix::InitConfig { swap_programs: [CPMM, Pubkey::default()], wsol_mint: WSOL }.data(),
    };
    // Stage C: fee config (0 % to start, so the older tests keep exact balances) and the treasury's WSOL account.
    let treasury = Pubkey::new_unique();
    send(&mut ctx, &[init, set_fee_ix(&admin.pubkey(), &config, treasury, 0), create_ata(&admin.pubkey(), &treasury, &WSOL)], &[&admin]).await.unwrap();
    let o = owner.pubkey();
    let vault = vault_pda(&config, &o);
    let owner_ix = |data: Vec<u8>| Instruction { program_id: ID, accounts: acc::OwnerOnly { owner: o, vault, config }.to_account_metas(None), data };
    let mut ixs = vec![Instruction {
        program_id: ID,
        accounts: acc::CreateVault { owner: o, config, vault, system_program: system_program::ID }.to_account_metas(None),
        data: ix::CreateVault {}.data(),
    }];
    ixs.extend(wrap(&o, &vault, 2 * SOL)); // deposit 2 SOL as WSOL
    ixs.push(owner_ix(ix::SetPolicy { policy: policy(T0 + 60) }.data()));
    ixs.push(owner_ix(ix::SetExecutor { executor: exec.pubkey() }.data()));
    ixs.push(set_terms_ix(&o, &vault, MAX_FEE_BPS, 0));
    send(&mut ctx, &ixs, &[&owner]).await.unwrap();
    (ctx, Env { owner, exec, admin, config, vault, mint, pool, creator, treasury })
}

struct Buy { signal: [u8; 32], signal_ts: i64, amount_in: u64, min_out: u64, route_amount: u64, out_override: Option<Pubkey>, extra: Vec<AccountMeta>, swap_program: Pubkey, mint: Pubkey }
impl Buy {
    fn new(e: &Env, n: u8, ts: i64) -> Buy {
        Buy { signal: [n; 32], signal_ts: ts, amount_in: SOL / 10, min_out: 1, route_amount: SOL / 10, out_override: None, extra: vec![], swap_program: CPMM, mint: e.mint }
    }
}
fn buy_ix(e: &Env, pool: &Pool, b: &Buy) -> Vec<Instruction> {
    let v = e.vault;
    let mut accounts = acc::ExecuteBuy {
        executor: e.exec.pubkey(), config: e.config, vault: v, receipt: receipt_pda(&v, &b.signal), position: position_pda(&v, &b.mint),
        wsol_mint: WSOL, token_mint: b.mint, vault_wsol: get_associated_token_address(&v, &WSOL),
        vault_token: get_associated_token_address(&v, &b.mint), swap_program: b.swap_program, token_program: spl_token::ID,
        system_program: system_program::ID, terms: terms_pda(&v), fee_config: fee_pda(&e.config),
        treasury_wsol: get_associated_token_address(&e.treasury, &WSOL),
    }.to_account_metas(None);
    accounts.extend(swap_accounts(&v, pool, &b.mint, b.out_override));
    accounts.extend(b.extra.clone());
    vec![
        create_ata(&e.exec.pubkey(), &v, &b.mint), // the executor creates the vault's token account (anyone can)
        Instruction {
            program_id: ID, accounts,
            data: ix::ExecuteBuy { args: BuyArgs { signal: b.signal, signal_ts: b.signal_ts, amount_in: b.amount_in, min_out: b.min_out, route_data: swap_data(b.route_amount, 1) } }.data(),
        },
    ]
}

#[tokio::test]
async fn buys_through_real_cpmm_within_caps() {
    if !ready() { return; }
    let (mut ctx, e) = setup().await;
    let now = T0 + 60;
    let (vw, vt) = (get_associated_token_address(&e.vault, &WSOL), get_associated_token_address(&e.vault, &e.mint));
    assert_eq!(balance(&mut ctx, &vw).await, 2 * SOL);

    let b = Buy::new(&e, 1, now - 30);
    send(&mut ctx, &buy_ix(&e, &e.pool, &b), &[&e.exec]).await.unwrap();
    let got = balance(&mut ctx, &vt).await;
    assert!(got > 0);
    assert_eq!(balance(&mut ctx, &vw).await, 2 * SOL - SOL / 10);
    let p: Position = fetch(&mut ctx, &position_pda(&e.vault, &e.mint)).await;
    assert_eq!((p.amount, p.cost, p.vault, p.mint), (got, SOL / 10, e.vault, e.mint));
    let v: Vault = fetch(&mut ctx, &e.vault).await;
    assert_eq!((v.bought_today, v.executions, v.open_positions), (SOL / 10, 1, 1));

    // Replay of the same signal is refused by the receipt.
    let r = send(&mut ctx, &buy_ix(&e, &e.pool, &b), &[&e.exec]).await;
    assert_eq!(code(r), Some(ACCOUNT_ALREADY_IN_USE));

    // Two more buys reach the 0.3 SOL daily cap; the fourth is refused before any swap.
    send(&mut ctx, &buy_ix(&e, &e.pool, &Buy::new(&e, 2, now)), &[&e.exec]).await.unwrap();
    send(&mut ctx, &buy_ix(&e, &e.pool, &Buy::new(&e, 3, now)), &[&e.exec]).await.unwrap();
    let held = balance(&mut ctx, &vt).await;
    let r = send(&mut ctx, &buy_ix(&e, &e.pool, &Buy::new(&e, 4, now)), &[&e.exec]).await;
    assert_eq!(code(r), ours(E::OverLimit));
    let p: Position = fetch(&mut ctx, &position_pda(&e.vault, &e.mint)).await;
    assert_eq!((p.amount, p.cost), (held, 3 * SOL / 10));
    assert_eq!(fetch::<Vault>(&mut ctx, &e.vault).await.open_positions, 1);

    // A day later the window resets.
    set_time(&mut ctx, now + 86_400).await;
    send(&mut ctx, &buy_ix(&e, &e.pool, &Buy::new(&e, 5, now + 86_400)), &[&e.exec]).await.unwrap();
    assert_eq!(fetch::<Vault>(&mut ctx, &e.vault).await.bought_today, SOL / 10);

    // The owner can take everything out at any time.
    let o = e.owner.pubkey();
    let all = balance(&mut ctx, &vt).await;
    let w = Instruction {
        program_id: ID,
        accounts: acc::Withdraw { owner: o, vault: e.vault, mint: e.mint, vault_token: vt, owner_token: get_associated_token_address(&o, &e.mint), token_program: spl_token::ID }.to_account_metas(None),
        data: ix::Withdraw { amount: all }.data(),
    };
    send(&mut ctx, &[create_ata(&o, &o, &e.mint), w], &[&e.owner]).await.unwrap();
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&o, &e.mint)).await, all);
}

#[tokio::test]
async fn refusals_before_the_swap() {
    if !ready() { return; }
    let (mut ctx, e) = setup().await;
    let now = T0 + 60;
    let try_buy = |b: Buy| buy_ix(&e, &e.pool, &b);

    let mut b = Buy::new(&e, 1, now - 121);
    assert_eq!(code(send(&mut ctx, &try_buy(b), &[&e.exec]).await), ours(E::StaleSignal));
    b = Buy::new(&e, 1, now + 121);
    assert_eq!(code(send(&mut ctx, &try_buy(b), &[&e.exec]).await), ours(E::StaleSignal));
    b = Buy::new(&e, 1, now);
    b.amount_in = SOL / 10 + 1;
    b.route_amount = b.amount_in;
    assert_eq!(code(send(&mut ctx, &try_buy(b), &[&e.exec]).await), ours(E::OverLimit));
    b = Buy::new(&e, 1, now);
    b.min_out = 0;
    assert_eq!(code(send(&mut ctx, &try_buy(b), &[&e.exec]).await), ours(E::ZeroAmount));
    // Swap program must be one of the config's: calling SPL Token directly is refused.
    b = Buy::new(&e, 1, now);
    b.swap_program = spl_token::ID;
    assert_eq!(code(send(&mut ctx, &try_buy(b), &[&e.exec]).await), ours(E::NotSwapProgram));
    // A token that still has a mint authority is refused by the default mint rules.
    let (bad_mint, bad_pool) = new_token_and_pool(&mut ctx, &e.creator, true).await;
    let mut b = Buy::new(&e, 1, now);
    b.mint = bad_mint;
    assert_eq!(code(send(&mut ctx, &buy_ix(&e, &bad_pool, &b), &[&e.exec]).await), ours(E::MintNotAllowed));
    // Buying WSOL with WSOL is not a buy.
    let mut b = Buy::new(&e, 1, now);
    b.mint = WSOL;
    assert_eq!(code(send(&mut ctx, &try_buy(b), &[&e.exec]).await), ours(E::MintNotAllowed));

    // Another signer, the owner, and a revoked or paused executor are refused.
    let stranger = funded(&mut ctx, SOL).await;
    let mut ixs = try_buy(Buy::new(&e, 1, now));
    ixs[0] = create_ata(&stranger.pubkey(), &e.vault, &e.mint);
    ixs[1].accounts[0].pubkey = stranger.pubkey();
    assert_eq!(code(send(&mut ctx, &ixs, &[&stranger]).await), ours(E::NotExecutor));

    let (o, a) = (e.owner.pubkey(), e.admin.pubkey());
    let owner_ix = |data: Vec<u8>| Instruction { program_id: ID, accounts: acc::OwnerOnly { owner: o, vault: e.vault, config: e.config }.to_account_metas(None), data };
    let admin_ix = |data: Vec<u8>| Instruction { program_id: ID, accounts: acc::AdminOnly { admin: a, config: e.config }.to_account_metas(None), data };
    send(&mut ctx, &[owner_ix(ix::SetPaused { paused: true }.data())], &[&e.owner]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &try_buy(Buy::new(&e, 1, now)), &[&e.exec]).await), ours(E::ExecutionPaused));
    send(&mut ctx, &[owner_ix(ix::SetPaused { paused: false }.data())], &[&e.owner]).await.unwrap();
    send(&mut ctx, &[admin_ix(ix::AdminSetPausedAll { paused: true }.data())], &[&e.admin]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &try_buy(Buy::new(&e, 1, now)), &[&e.exec]).await), ours(E::ExecutionPaused));
    send(&mut ctx, &[admin_ix(ix::AdminSetPausedAll { paused: false }.data())], &[&e.admin]).await.unwrap();
    send(&mut ctx, &[admin_ix(ix::AdminRevoke { key: e.exec.pubkey() }.data())], &[&e.admin]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &try_buy(Buy::new(&e, 1, now)), &[&e.exec]).await), ours(E::NotExecutor));

    // Expiry.
    set_time(&mut ctx, now + 8 * 86_400).await;
    let r = send(&mut ctx, &try_buy(Buy::new(&e, 1, now + 8 * 86_400)), &[&e.exec]).await;
    assert!(matches!(code(r), Some(c) if c == u32::from(E::NotExecutor) || c == u32::from(E::Expired)));
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&e.vault, &WSOL)).await, 2 * SOL); // nothing moved
}

#[tokio::test]
async fn hostile_routes_revert() {
    if !ready() { return; }
    let (mut ctx, e) = setup().await;
    let now = T0 + 60;
    let vw = get_associated_token_address(&e.vault, &WSOL);

    // Output sent to the executor's own account: the vault receives nothing, so min_out fails.
    let thief = get_associated_token_address(&e.exec.pubkey(), &e.mint);
    send(&mut ctx, &[create_ata(&e.exec.pubkey(), &e.exec.pubkey(), &e.mint)], &[&e.exec]).await.unwrap();
    let mut b = Buy::new(&e, 1, now);
    b.out_override = Some(thief);
    assert_eq!(code(send(&mut ctx, &buy_ix(&e, &e.pool, &b), &[&e.exec]).await), ours(E::MinOutNotMet));

    // The route tries to take more than amount_in.
    let mut b = Buy::new(&e, 1, now);
    b.amount_in = SOL / 20;
    b.route_amount = SOL / 10;
    assert_eq!(code(send(&mut ctx, &buy_ix(&e, &e.pool, &b), &[&e.exec]).await), ours(E::OverSpent));

    // min_out above what the pool gives.
    let mut b = Buy::new(&e, 1, now);
    b.min_out = u64::MAX;
    assert_eq!(code(send(&mut ctx, &buy_ix(&e, &e.pool, &b), &[&e.exec]).await), ours(E::MinOutNotMet));

    // A third vault token account handed to the swap is refused before the call.
    let other = Keypair::new();
    let rent = ctx.banks_client.get_rent().await.unwrap().minimum_balance(spl_token::state::Mint::LEN);
    send(&mut ctx, &[
        system_instruction::create_account(&e.creator.pubkey(), &other.pubkey(), rent, spl_token::state::Mint::LEN as u64, &spl_token::ID),
        spl_token::instruction::initialize_mint2(&spl_token::ID, &other.pubkey(), &e.creator.pubkey(), None, 6).unwrap(),
        create_ata(&e.creator.pubkey(), &e.vault, &other.pubkey()),
    ], &[&e.creator, &other]).await.unwrap();
    let mut b = Buy::new(&e, 1, now);
    b.extra = vec![AccountMeta::new(get_associated_token_address(&e.vault, &other.pubkey()), false)];
    assert_eq!(code(send(&mut ctx, &buy_ix(&e, &e.pool, &b), &[&e.exec]).await), ours(E::FenceViolation));

    assert_eq!(balance(&mut ctx, &vw).await, 2 * SOL);
    assert!(ctx.banks_client.get_account(position_pda(&e.vault, &e.mint)).await.unwrap().is_none());
}

#[tokio::test]
async fn receipts_close_after_two_days_only() {
    if !ready() { return; }
    let (mut ctx, e) = setup().await;
    let now = T0 + 60;
    let b = Buy::new(&e, 9, now);
    send(&mut ctx, &buy_ix(&e, &e.pool, &b), &[&e.exec]).await.unwrap();
    let r = receipt_pda(&e.vault, &b.signal);
    let close = |payer: Pubkey| Instruction { program_id: ID, accounts: acc::CloseReceipt { payer, receipt: r }.to_account_metas(None), data: ix::CloseReceipt {}.data() };
    assert_eq!(code(send(&mut ctx, &[close(e.exec.pubkey())], &[]).await), ours(E::ReceiptTooNew));
    set_time(&mut ctx, now + RECEIPT_CLOSE_AFTER_SECONDS).await;
    // Rent goes back to the payer only.
    assert!(send(&mut ctx, &[close(e.owner.pubkey())], &[]).await.is_err());
    send(&mut ctx, &[close(e.exec.pubkey())], &[]).await.unwrap();
    assert!(ctx.banks_client.get_account(r).await.unwrap().is_none());
    // Re-sending the old signal is still refused (stale), so closing never enables a replay.
    let r = send(&mut ctx, &buy_ix(&e, &e.pool, &b), &[&e.exec]).await;
    assert_eq!(code(r), ours(E::StaleSignal));
}

/// CPMM accounts for `owner` selling `mint` for WSOL.
fn sell_accounts(owner: &Pubkey, pool: &Pool, mint: &Pubkey, out_override: Option<Pubkey>) -> Vec<AccountMeta> {
    let (input, output) = (get_associated_token_address(owner, mint), out_override.unwrap_or(get_associated_token_address(owner, &WSOL)));
    vec![
        AccountMeta::new_readonly(*owner, false), AccountMeta::new_readonly(cpmm_auth(), false), AccountMeta::new_readonly(CPMM_CONFIG, false),
        AccountMeta::new(pool.address, false), AccountMeta::new(input, false), AccountMeta::new(output, false),
        AccountMeta::new(pool.vault(mint), false), AccountMeta::new(pool.vault(&WSOL), false),
        AccountMeta::new_readonly(spl_token::ID, false), AccountMeta::new_readonly(spl_token::ID, false),
        AccountMeta::new_readonly(*mint, false), AccountMeta::new_readonly(WSOL, false), AccountMeta::new(pool.observation, false),
    ]
}

struct Sell { signal: [u8; 32], signal_ts: i64, share_bps: u16, min_out: u64, route_amount: Option<u64>, out_override: Option<Pubkey>, exit: bool }
fn sell(n: u8, ts: i64, share_bps: u16) -> Sell { Sell { signal: [n; 32], signal_ts: ts, share_bps, min_out: 1, route_amount: None, out_override: None, exit: false } }
fn exit(n: u8, ts: i64, share_bps: u16) -> Sell { Sell { exit: true, ..sell(n, ts, share_bps) } }

async fn sell_ix(ctx: &mut ProgramTestContext, e: &Env, s: &Sell) -> Instruction {
    let v = e.vault;
    let pos = position_pda(&v, &e.mint);
    let payer = match ctx.banks_client.get_account(pos).await.unwrap() {
        Some(_) => fetch::<Position>(ctx, &pos).await.payer,
        None => e.exec.pubkey(),
    };
    // What the program will sell (it recomputes this itself; the route must not ask for more).
    let amount = match ctx.banks_client.get_account(pos).await.unwrap() {
        Some(_) => {
            let p: Position = fetch(ctx, &pos).await;
            let bal = balance(ctx, &get_associated_token_address(&v, &e.mint)).await;
            ozran_trading_vault::math::sell_amount(p.amount, s.share_bps, bal).map(|x| x.0).unwrap_or(1)
        }
        None => 1,
    };
    let mut accounts = acc::ExecuteSell {
        executor: e.exec.pubkey(), config: e.config, vault: v, receipt: receipt_pda(&v, &s.signal), position: pos, position_payer: payer,
        wsol_mint: WSOL, token_mint: e.mint, vault_wsol: get_associated_token_address(&v, &WSOL),
        vault_token: get_associated_token_address(&v, &e.mint), swap_program: CPMM, token_program: spl_token::ID, system_program: system_program::ID,
        terms: terms_pda(&v), fee_config: fee_pda(&e.config), treasury_wsol: get_associated_token_address(&e.treasury, &WSOL),
    }.to_account_metas(None);
    accounts.extend(sell_accounts(&v, &e.pool, &e.mint, s.out_override));
    let args = SellArgs { signal: s.signal, signal_ts: s.signal_ts, share_bps: s.share_bps, min_out: s.min_out, route_data: swap_data(s.route_amount.unwrap_or(amount), 1) };
    Instruction { program_id: ID, accounts, data: if s.exit { ix::ExecuteExit { args }.data() } else { ix::ExecuteSell { args }.data() } }
}

async fn set_policy(ctx: &mut ProgramTestContext, e: &Env, p: Policy) {
    let o = e.owner.pubkey();
    let i = Instruction { program_id: ID, accounts: acc::OwnerOnly { owner: o, vault: e.vault, config: e.config }.to_account_metas(None), data: ix::SetPolicy { policy: p }.data() };
    send(ctx, &[i], &[&e.owner]).await.unwrap();
}

#[tokio::test]
async fn sells_follow_the_leader_share_and_close_the_position() {
    if !ready() { return; }
    let (mut ctx, e) = setup().await;
    let now = T0 + 60;
    let (vw, vt) = (get_associated_token_address(&e.vault, &WSOL), get_associated_token_address(&e.vault, &e.mint));
    send(&mut ctx, &buy_ix(&e, &e.pool, &Buy::new(&e, 1, now)), &[&e.exec]).await.unwrap();
    send(&mut ctx, &buy_ix(&e, &e.pool, &Buy::new(&e, 2, now)), &[&e.exec]).await.unwrap();
    let p0: Position = fetch(&mut ctx, &position_pda(&e.vault, &e.mint)).await;
    // The owner also deposits tokens by hand; automation must never sell those.
    let manual = 7_777_000u64;
    let t = spl_token::instruction::transfer(&spl_token::ID, &get_associated_token_address(&e.creator.pubkey(), &e.mint), &vt, &e.creator.pubkey(), &[], manual).unwrap();
    send(&mut ctx, &[t], &[&e.creator]).await.unwrap();

    // Leader sells 50%.
    let w0 = balance(&mut ctx, &vw).await;
    let i = sell_ix(&mut ctx, &e, &sell(10, now, 5_000)).await;
    send(&mut ctx, &[i], &[&e.exec]).await.unwrap();
    let p1: Position = fetch(&mut ctx, &position_pda(&e.vault, &e.mint)).await;
    assert_eq!(p1.amount, p0.amount - p0.amount / 2);
    assert_eq!(p1.cost, p0.cost - p0.cost / 2);
    assert!(balance(&mut ctx, &vw).await > w0);
    let v: Vault = fetch(&mut ctx, &e.vault).await;
    assert_eq!((v.sells_today, v.open_positions), (1, 1));

    // Replay of the sell signal is refused.
    let i = sell_ix(&mut ctx, &e, &sell(10, now, 5_000)).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), Some(ACCOUNT_ALREADY_IN_USE));

    // Leader exits: the rest of the position is sold, the hand-deposited tokens stay, the position closes and its
    // rent goes back to the executor that paid it.
    let exec_before = ctx.banks_client.get_balance(e.exec.pubkey()).await.unwrap();
    let i = sell_ix(&mut ctx, &e, &sell(11, now, 10_000)).await;
    send(&mut ctx, &[i], &[&e.exec]).await.unwrap();
    assert_eq!(balance(&mut ctx, &vt).await, manual);
    assert!(ctx.banks_client.get_account(position_pda(&e.vault, &e.mint)).await.unwrap().is_none());
    assert!(ctx.banks_client.get_balance(e.exec.pubkey()).await.unwrap() > exec_before - 10_000_000); // rent came back, minus receipt
    assert_eq!(fetch::<Vault>(&mut ctx, &e.vault).await.open_positions, 0);

    // Nothing left to sell: the next sell signal fails (no position).
    let i = sell_ix(&mut ctx, &e, &sell(12, now, 10_000)).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), Some(3012)); // AccountNotInitialized: no position
    assert_eq!(balance(&mut ctx, &vt).await, manual);
}

#[tokio::test]
async fn sell_refusals_and_hostile_routes() {
    if !ready() { return; }
    let (mut ctx, e) = setup().await;
    let now = T0 + 60;
    let vt = get_associated_token_address(&e.vault, &e.mint);
    send(&mut ctx, &buy_ix(&e, &e.pool, &Buy::new(&e, 1, now)), &[&e.exec]).await.unwrap();
    let held = balance(&mut ctx, &vt).await;

    for bad in [0u16, 10_001] {
        let i = sell_ix(&mut ctx, &e, &sell(20, now, bad)).await;
        assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::InvalidShare));
    }
    let mut s = sell(20, now - 121, 5_000);
    let i = sell_ix(&mut ctx, &e, &s).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::StaleSignal));
    // Route asks to sell more than the share.
    s = sell(20, now, 5_000);
    s.route_amount = Some(held);
    let i = sell_ix(&mut ctx, &e, &s).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::OverSpent));
    // Proceeds sent to the executor instead of the vault.
    send(&mut ctx, &[create_ata(&e.exec.pubkey(), &e.exec.pubkey(), &WSOL)], &[&e.exec]).await.unwrap();
    s = sell(20, now, 5_000);
    s.out_override = Some(get_associated_token_address(&e.exec.pubkey(), &WSOL));
    let i = sell_ix(&mut ctx, &e, &s).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::MinOutNotMet));
    s = sell(20, now, 5_000);
    s.min_out = u64::MAX;
    let i = sell_ix(&mut ctx, &e, &s).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::MinOutNotMet));

    // Sell floor 100%: selling right after buying returns less than the cost (fees), so it is refused.
    let mut p = policy(now);
    p.sell_floor_bps = 10_000;
    set_policy(&mut ctx, &e, p).await;
    let i = sell_ix(&mut ctx, &e, &sell(20, now, 5_000)).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::FloorNotMet));
    // A 50% floor lets it through.
    p.sell_floor_bps = 5_000;
    set_policy(&mut ctx, &e, p).await;
    let i = sell_ix(&mut ctx, &e, &sell(21, now, 2_000)).await;
    send(&mut ctx, &[i], &[&e.exec]).await.unwrap();

    // Daily sell count: 1 allowed, the second is refused; sells off is refused.
    p.sell_floor_bps = 0;
    p.daily_sell_count = 1;
    set_policy(&mut ctx, &e, p).await;
    let i = sell_ix(&mut ctx, &e, &sell(22, now, 2_000)).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::SellsOff));
    p.allow_sells = false;
    p.daily_sell_count = 0;
    set_policy(&mut ctx, &e, p).await;
    set_time(&mut ctx, now + 86_400).await;
    let i = sell_ix(&mut ctx, &e, &sell(23, now + 86_400, 2_000)).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::SellsOff));
    // With sells back on, the new day allows a sell again.
    p.allow_sells = true;
    p.daily_sell_count = 1;
    p.expires_at = now + 86_400 + 7 * 86_400;
    let o = e.owner.pubkey();
    let i = Instruction { program_id: ID, accounts: acc::OwnerOnly { owner: o, vault: e.vault, config: e.config }.to_account_metas(None), data: ix::SetPolicy { policy: p }.data() };
    send(&mut ctx, &[i], &[&e.owner]).await.unwrap();
    let i = sell_ix(&mut ctx, &e, &sell(24, now + 86_400, 2_000)).await;
    send(&mut ctx, &[i], &[&e.exec]).await.unwrap();
}

#[tokio::test]
async fn close_vault_needs_positions_closed() {
    if !ready() { return; }
    let (mut ctx, e) = setup().await;
    let now = T0 + 60;
    send(&mut ctx, &buy_ix(&e, &e.pool, &Buy::new(&e, 1, now)), &[&e.exec]).await.unwrap();
    let o = e.owner.pubkey();
    let close = Instruction { program_id: ID, accounts: acc::CloseVault { owner: o, vault: e.vault }.to_account_metas(None), data: ix::CloseVault {}.data() };
    assert_eq!(code(send(&mut ctx, std::slice::from_ref(&close), &[&e.owner]).await), ours(E::OpenPositions));
    let i = sell_ix(&mut ctx, &e, &sell(2, now, 10_000)).await;
    send(&mut ctx, &[i], &[&e.exec]).await.unwrap();
    send(&mut ctx, &[close], &[&e.owner]).await.unwrap();
}

// ---- Stage C ----

#[tokio::test]
async fn fee_is_paid_from_the_budget_and_capped() {
    if !ready() { return; }
    let (mut ctx, e) = setup().await;
    let now = T0 + 60;
    let (vw, tw) = (get_associated_token_address(&e.vault, &WSOL), get_associated_token_address(&e.treasury, &WSOL));
    let admin = e.admin.pubkey();
    // The admin cannot set more than 1 %, nor a missing treasury; nobody else can set it at all.
    assert_eq!(code(send(&mut ctx, &[set_fee_ix(&admin, &e.config, e.treasury, MAX_FEE_BPS + 1)], &[&e.admin]).await), ours(E::InvalidFee));
    assert_eq!(code(send(&mut ctx, &[set_fee_ix(&admin, &e.config, Pubkey::default(), 30)], &[&e.admin]).await), ours(E::InvalidFee));
    let o = e.owner.pubkey();
    assert_eq!(code(send(&mut ctx, &[set_fee_ix(&o, &e.config, o, 30)], &[&e.owner]).await), ours(E::NotAdmin));
    send(&mut ctx, &[set_fee_ix(&admin, &e.config, e.treasury, 30)], &[&e.admin]).await.unwrap();

    // Swap plus fee must fit in amount_in: a route that spends all of it leaves no room for the fee.
    assert_eq!(code(send(&mut ctx, &buy_ix(&e, &e.pool, &Buy::new(&e, 1, now)), &[&e.exec]).await), ours(E::OverSpent));
    let mut b = Buy::new(&e, 2, now);
    b.route_amount = SOL / 10 * 9_970 / 10_000;
    send(&mut ctx, &buy_ix(&e, &e.pool, &b), &[&e.exec]).await.unwrap();
    let fee = b.route_amount * 30 / 10_000;
    assert_eq!(balance(&mut ctx, &tw).await, fee);
    assert_eq!(balance(&mut ctx, &vw).await, 2 * SOL - b.route_amount - fee);
    let p: Position = fetch(&mut ctx, &position_pda(&e.vault, &e.mint)).await;
    assert_eq!(p.cost, b.route_amount); // cost is the swap; the fee is shown separately

    // Sell: the fee comes out of the proceeds; min_out is checked after it.
    let before = (balance(&mut ctx, &vw).await, balance(&mut ctx, &tw).await);
    let i = sell_ix(&mut ctx, &e, &sell(3, now, 10_000)).await;
    send(&mut ctx, &[i], &[&e.exec]).await.unwrap();
    let (net, paid) = (balance(&mut ctx, &vw).await - before.0, balance(&mut ctx, &tw).await - before.1);
    assert!(net > 0 && paid > 0);
    assert_eq!(paid, (net + paid) * 30 / 10_000);

    // The owner lowers what they accept below the config's fee: every execution is refused.
    send(&mut ctx, &[set_terms_ix(&o, &e.vault, 10, 0)], &[&e.owner]).await.unwrap();
    let mut b = Buy::new(&e, 4, now);
    b.route_amount = SOL / 20;
    assert_eq!(code(send(&mut ctx, &buy_ix(&e, &e.pool, &b), &[&e.exec]).await), ours(E::FeeNotAccepted));
    // Owner terms are validated, and only the owner can set them.
    assert_eq!(code(send(&mut ctx, &[set_terms_ix(&o, &e.vault, MAX_FEE_BPS + 1, 0)], &[&e.owner]).await), ours(E::InvalidFee));
    assert_eq!(code(send(&mut ctx, &[set_terms_ix(&o, &e.vault, 0, MAX_EXIT_FLOOR_BPS + 1)], &[&e.owner]).await), ours(E::InvalidTerms));
    let x = e.exec.pubkey();
    assert_eq!(code(send(&mut ctx, &[set_terms_ix(&x, &e.vault, MAX_FEE_BPS, 0)], &[&e.exec]).await), ours(E::NotOwner));
}

#[tokio::test]
async fn fee_goes_only_to_the_configured_treasury() {
    if !ready() { return; }
    let (mut ctx, mut e) = setup().await;
    let now = T0 + 60;
    send(&mut ctx, &[set_fee_ix(&e.admin.pubkey(), &e.config, e.treasury, 30)], &[&e.admin]).await.unwrap();
    // The executor passes its own WSOL account as the treasury: refused by the account constraint.
    send(&mut ctx, &[create_ata(&e.exec.pubkey(), &e.exec.pubkey(), &WSOL)], &[&e.exec]).await.unwrap();
    e.treasury = e.exec.pubkey();
    let mut b = Buy::new(&e, 1, now);
    b.route_amount = SOL / 20;
    let r = send(&mut ctx, &buy_ix(&e, &e.pool, &b), &[&e.exec]).await;
    assert!(r.is_err());
    assert_ne!(code(r), None);
}

#[tokio::test]
async fn self_exits_need_owner_terms_and_respect_the_floor() {
    if !ready() { return; }
    let (mut ctx, e) = setup().await;
    let now = T0 + 60;
    send(&mut ctx, &buy_ix(&e, &e.pool, &Buy::new(&e, 1, now)), &[&e.exec]).await.unwrap();
    let o = e.owner.pubkey();
    // Off by default.
    let i = sell_ix(&mut ctx, &e, &exit(10, now, 10_000)).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::ExitsOff));
    // Take-profit at +50 %: the price has not moved, so the exit is refused.
    send(&mut ctx, &[set_terms_ix(&o, &e.vault, MAX_FEE_BPS, 15_000)], &[&e.owner]).await.unwrap();
    let i = sell_ix(&mut ctx, &e, &exit(11, now, 10_000)).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::FloorNotMet));
    // Stop-loss at −30 %: the executor can exit, but never below 70 % of the cost.
    send(&mut ctx, &[set_terms_ix(&o, &e.vault, MAX_FEE_BPS, 7_000)], &[&e.owner]).await.unwrap();
    let i = sell_ix(&mut ctx, &e, &exit(12, now, 5_000)).await;
    send(&mut ctx, &[i], &[&e.exec]).await.unwrap();
    // Replay of the exit id is refused; freshness applies.
    let i = sell_ix(&mut ctx, &e, &exit(12, now, 5_000)).await;
    assert!(send(&mut ctx, &[i], &[&e.exec]).await.is_err());
    let i = sell_ix(&mut ctx, &e, &exit(13, now - 121, 5_000)).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::StaleSignal));
    // The owner's pause stops exits too.
    let i = Instruction { program_id: ID, accounts: acc::OwnerOnly { owner: o, vault: e.vault, config: e.config }.to_account_metas(None), data: ix::SetPaused { paused: true }.data() };
    send(&mut ctx, &[i], &[&e.owner]).await.unwrap();
    let i = sell_ix(&mut ctx, &e, &exit(14, now, 10_000)).await;
    assert_eq!(code(send(&mut ctx, &[i], &[&e.exec]).await), ours(E::ExecutionPaused));
}

#[tokio::test]
async fn owner_closes_a_position_record() {
    if !ready() { return; }
    let (mut ctx, e) = setup().await;
    let now = T0 + 60;
    send(&mut ctx, &buy_ix(&e, &e.pool, &Buy::new(&e, 1, now)), &[&e.exec]).await.unwrap();
    let pos = position_pda(&e.vault, &e.mint);
    let ix_for = |owner: Pubkey, payer: Pubkey| Instruction { program_id: ID,
        accounts: acc::ClosePosition { owner, vault: e.vault, position: pos, position_payer: payer }.to_account_metas(None), data: ix::ClosePosition {}.data() };
    let (o, x) = (e.owner.pubkey(), e.exec.pubkey());
    // Only the owner; rent only back to who paid it.
    assert_eq!(code(send(&mut ctx, &[ix_for(x, x)], &[&e.exec]).await), ours(E::NotOwner));
    assert!(send(&mut ctx, &[ix_for(o, o)], &[&e.owner]).await.is_err());
    let rent_before = ctx.banks_client.get_balance(x).await.unwrap();
    let held = balance(&mut ctx, &get_associated_token_address(&e.vault, &e.mint)).await;
    send(&mut ctx, &[ix_for(o, x)], &[&e.owner]).await.unwrap();
    assert!(ctx.banks_client.get_account(pos).await.unwrap().is_none());
    assert!(ctx.banks_client.get_balance(x).await.unwrap() > rent_before);
    let v: Vault = fetch(&mut ctx, &e.vault).await;
    assert_eq!(v.open_positions, 0);
    // The tokens stay in the vault, and automation can no longer sell them.
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&e.vault, &e.mint)).await, held);
    let i = sell_ix(&mut ctx, &e, &sell(2, now, 10_000)).await;
    assert!(send(&mut ctx, &[i], &[&e.exec]).await.is_err());
}
