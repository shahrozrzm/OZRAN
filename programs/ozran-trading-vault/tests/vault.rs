//! Stage S1 tests: vault, policy, executor, pause, admin stop powers and withdraw, against the real SPL Token and
//! Associated Token programs (solana-program-test). The vault program runs natively on the host.
#![allow(deprecated)] // solana_sdk::system_instruction re-export

use anchor_lang::{solana_program::program_pack::Pack, AccountDeserialize, InstructionData, ToAccountMetas};
use anchor_spl::associated_token::{get_associated_token_address, spl_associated_token_account};
use anchor_spl::token::spl_token;
use ozran_trading_vault::errors::VaultError as E;
use ozran_trading_vault::state::*;
use ozran_trading_vault::{accounts as acc, instruction as ix, ID};
use solana_program_test::{processor, BanksClientError, ProgramTest, ProgramTestBanksClientExt, ProgramTestContext};
use solana_sdk::{
    account_info::AccountInfo, clock::Clock, entrypoint::ProgramResult, instruction::Instruction, instruction::InstructionError,
    pubkey::Pubkey, signature::Keypair, signer::Signer, system_instruction, system_program, transaction::Transaction,
    transaction::TransactionError,
};

fn entry<'a, 'b, 'c>(program_id: &'a Pubkey, accounts: &'b [AccountInfo<'c>], data: &[u8]) -> ProgramResult {
    // Anchor's entrypoint wants one lifetime for the slice and its items. The slice outlives the call, so this is sound here.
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
const CONSTRAINT_TOKEN_OWNER: u32 = 2015;
const ACCOUNT_NOT_INITIALIZED: u32 = 3012;

const T0: i64 = 1_800_000_000;
const CPMM: Pubkey = solana_sdk::pubkey!("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb");

async fn send(ctx: &mut ProgramTestContext, ixs: &[Instruction], signers: &[&Keypair]) -> Result<(), BanksClientError> {
    let bh = ctx.banks_client.get_new_latest_blockhash(&ctx.last_blockhash).await.unwrap();
    ctx.last_blockhash = bh;
    let mut all: Vec<&Keypair> = vec![&ctx.payer];
    all.extend_from_slice(signers);
    let tx = Transaction::new_signed_with_payer(ixs, Some(&ctx.payer.pubkey()), &all, bh);
    ctx.banks_client.process_transaction(tx).await
}

async fn funded(ctx: &mut ProgramTestContext) -> Keypair {
    let k = Keypair::new();
    let fund = system_instruction::transfer(&ctx.payer.pubkey(), &k.pubkey(), 2_000_000_000);
    send(ctx, &[fund], &[]).await.unwrap();
    k
}

async fn create_mint(ctx: &mut ProgramTestContext, authority: &Pubkey) -> Pubkey {
    let mint = Keypair::new();
    let rent = ctx.banks_client.get_rent().await.unwrap().minimum_balance(spl_token::state::Mint::LEN);
    let ixs = [
        system_instruction::create_account(&ctx.payer.pubkey(), &mint.pubkey(), rent, spl_token::state::Mint::LEN as u64, &spl_token::ID),
        spl_token::instruction::initialize_mint2(&spl_token::ID, &mint.pubkey(), authority, None, 6).unwrap(),
    ];
    send(ctx, &ixs, &[&mint]).await.unwrap();
    mint.pubkey()
}

async fn ata(ctx: &mut ProgramTestContext, owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    let ix = spl_associated_token_account::instruction::create_associated_token_account_idempotent(&ctx.payer.pubkey(), owner, mint, &spl_token::ID);
    send(ctx, &[ix], &[]).await.unwrap();
    get_associated_token_address(owner, mint)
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

fn config_pda(admin: &Pubkey) -> Pubkey { Pubkey::find_program_address(&[CONFIG_SEED, admin.as_ref()], &ID).0 }
fn vault_pda(config: &Pubkey, owner: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[VAULT_SEED, config.as_ref(), owner.as_ref()], &ID).0
}

fn init_config_ix(admin: &Pubkey, swap: [Pubkey; 2]) -> Instruction {
    Instruction {
        program_id: ID,
        accounts: acc::InitConfig { admin: *admin, config: config_pda(admin), system_program: system_program::ID }.to_account_metas(None),
        data: ix::InitConfig { swap_programs: swap, wsol_mint: spl_token::native_mint::ID }.data(),
    }
}
fn create_vault_ix(config: &Pubkey, owner: &Pubkey) -> Instruction {
    Instruction {
        program_id: ID,
        accounts: acc::CreateVault { owner: *owner, config: *config, vault: vault_pda(config, owner), system_program: system_program::ID }
            .to_account_metas(None),
        data: ix::CreateVault {}.data(),
    }
}
fn owner_metas(signer: &Pubkey, vault: &Pubkey, config: &Pubkey) -> Vec<solana_sdk::instruction::AccountMeta> {
    acc::OwnerOnly { owner: *signer, vault: *vault, config: *config }.to_account_metas(None)
}
fn set_policy_ix(signer: &Pubkey, vault: &Pubkey, config: &Pubkey, policy: Policy) -> Instruction {
    Instruction { program_id: ID, accounts: owner_metas(signer, vault, config), data: ix::SetPolicy { policy }.data() }
}
fn set_executor_ix(signer: &Pubkey, vault: &Pubkey, config: &Pubkey, executor: Pubkey) -> Instruction {
    Instruction { program_id: ID, accounts: owner_metas(signer, vault, config), data: ix::SetExecutor { executor }.data() }
}
fn set_paused_ix(signer: &Pubkey, vault: &Pubkey, config: &Pubkey, paused: bool) -> Instruction {
    Instruction { program_id: ID, accounts: owner_metas(signer, vault, config), data: ix::SetPaused { paused }.data() }
}
fn admin_ix(admin: &Pubkey, config: &Pubkey, data: Vec<u8>) -> Instruction {
    Instruction { program_id: ID, accounts: acc::AdminOnly { admin: *admin, config: *config }.to_account_metas(None), data }
}
fn withdraw_ix(signer: &Pubkey, vault: &Pubkey, mint: &Pubkey, dest_owner: &Pubkey, amount: u64) -> Instruction {
    Instruction {
        program_id: ID,
        accounts: acc::Withdraw {
            owner: *signer, vault: *vault, mint: *mint, vault_token: get_associated_token_address(vault, mint),
            owner_token: get_associated_token_address(dest_owner, mint), token_program: spl_token::ID,
        }.to_account_metas(None),
        data: ix::Withdraw { amount }.data(),
    }
}

fn policy() -> Policy {
    Policy { max_buy: 100_000_000, daily_buy_cap: 500_000_000, daily_sell_count: 5, expires_at: T0 + 7 * 86_400,
        allow_sells: true, sell_floor_bps: 0, mint_rules: RULE_NO_FREEZE_AUTHORITY | RULE_NO_MINT_AUTHORITY }
}

struct Env { admin: Keypair, owner: Keypair, config: Pubkey, vault: Pubkey, mint: Pubkey, mint_auth: Keypair }

async fn setup() -> (ProgramTestContext, Env) {
    let mut pt = ProgramTest::new("ozran_trading_vault", ID, processor!(entry));
    pt.prefer_bpf(false);
    let mut ctx = pt.start_with_context().await;
    let mut c: Clock = ctx.banks_client.get_sysvar().await.unwrap();
    c.unix_timestamp = T0;
    ctx.set_sysvar(&c);
    let admin = funded(&mut ctx).await;
    let owner = funded(&mut ctx).await;
    send(&mut ctx, &[init_config_ix(&admin.pubkey(), [CPMM, Pubkey::default()])], &[&admin]).await.unwrap();
    let config = config_pda(&admin.pubkey());
    send(&mut ctx, &[create_vault_ix(&config, &owner.pubkey())], &[&owner]).await.unwrap();
    let vault = vault_pda(&config, &owner.pubkey());
    // A token deposited into the vault by plain transfer (what the UI does): 1,000 units in the vault's ATA.
    let mint_auth = Keypair::new();
    let mint = create_mint(&mut ctx, &mint_auth.pubkey()).await;
    let va = ata(&mut ctx, &vault, &mint).await;
    let m = spl_token::instruction::mint_to(&spl_token::ID, &mint, &va, &mint_auth.pubkey(), &[], 1_000).unwrap();
    send(&mut ctx, &[m], &[&mint_auth]).await.unwrap();
    (ctx, Env { admin, owner, config, vault, mint, mint_auth })
}

#[tokio::test]
async fn config_refuses_dangerous_swap_programs() {
    let (mut ctx, _) = setup().await;
    for bad in [spl_token::ID, anchor_spl::token_2022::ID, spl_associated_token_account::ID, system_program::ID, ID, Pubkey::default()] {
        let a = funded(&mut ctx).await;
        let r = send(&mut ctx, &[init_config_ix(&a.pubkey(), [bad, Pubkey::default()])], &[&a]).await;
        assert_eq!(code(r), ours(E::InvalidSwapPrograms), "{bad}");
        // A forbidden program in the second slot is refused too.
        if bad != Pubkey::default() {
            let r = send(&mut ctx, &[init_config_ix(&a.pubkey(), [CPMM, bad])], &[&a]).await;
            assert_eq!(code(r), ours(E::InvalidSwapPrograms), "slot 2 {bad}");
        }
    }
}

#[tokio::test]
async fn vault_starts_off_and_bound_to_config() {
    let (mut ctx, e) = setup().await;
    let v: Vault = fetch(&mut ctx, &e.vault).await;
    assert_eq!(v.owner, e.owner.pubkey());
    assert_eq!(v.config, e.config);
    assert_eq!(v.executor, Pubkey::default());
    assert_eq!(v.policy, Policy::default());
    let c: Config = fetch(&mut ctx, &e.config).await;
    assert_eq!(c.admin, e.admin.pubkey());
    assert_eq!(c.swap_programs, [CPMM, Pubkey::default()]);
    // The same owner cannot create a second vault in this config.
    assert!(send(&mut ctx, &[create_vault_ix(&e.config, &e.owner.pubkey())], &[&e.owner]).await.is_err());
}

#[tokio::test]
async fn policy_only_by_owner_and_validated() {
    let (mut ctx, e) = setup().await;
    let o = e.owner.pubkey();
    let mut bad = policy();
    bad.expires_at = T0 + 31 * 86_400;
    assert_eq!(code(send(&mut ctx, &[set_policy_ix(&o, &e.vault, &e.config, bad)], &[&e.owner]).await), ours(E::InvalidExpiry));
    let mut bad = policy();
    bad.daily_buy_cap = MAX_DAILY_BUY_LAMPORTS + 1;
    assert_eq!(code(send(&mut ctx, &[set_policy_ix(&o, &e.vault, &e.config, bad)], &[&e.owner]).await), ours(E::InvalidPolicy));

    let stranger = funded(&mut ctx).await;
    let r = send(&mut ctx, &[set_policy_ix(&stranger.pubkey(), &e.vault, &e.config, policy())], &[&stranger]).await;
    assert_eq!(code(r), ours(E::NotOwner));
    // The admin is no owner either.
    let r = send(&mut ctx, &[set_policy_ix(&e.admin.pubkey(), &e.vault, &e.config, policy())], &[&e.admin]).await;
    assert_eq!(code(r), ours(E::NotOwner));

    send(&mut ctx, &[set_policy_ix(&o, &e.vault, &e.config, policy())], &[&e.owner]).await.unwrap();
    let v: Vault = fetch(&mut ctx, &e.vault).await;
    assert_eq!(v.policy, policy());
}

#[tokio::test]
async fn executor_set_revoked_and_refused() {
    let (mut ctx, e) = setup().await;
    let o = e.owner.pubkey();
    let exec = Keypair::new().pubkey();
    // Not the owner, not the vault itself.
    assert_eq!(code(send(&mut ctx, &[set_executor_ix(&o, &e.vault, &e.config, o)], &[&e.owner]).await), ours(E::InvalidExecutor));
    assert_eq!(code(send(&mut ctx, &[set_executor_ix(&o, &e.vault, &e.config, e.vault)], &[&e.owner]).await), ours(E::InvalidExecutor));
    send(&mut ctx, &[set_executor_ix(&o, &e.vault, &e.config, exec)], &[&e.owner]).await.unwrap();
    assert_eq!(fetch::<Vault>(&mut ctx, &e.vault).await.executor, exec);

    // A stranger cannot set an executor.
    let s = funded(&mut ctx).await;
    let r = send(&mut ctx, &[set_executor_ix(&s.pubkey(), &e.vault, &e.config, s.pubkey())], &[&s]).await;
    assert_eq!(code(r), ours(E::NotOwner));

    // Admin revokes the key everywhere: the owner can no longer authorise it.
    let a = e.admin.pubkey();
    send(&mut ctx, &[admin_ix(&a, &e.config, ix::AdminRevoke { key: exec }.data())], &[&e.admin]).await.unwrap();
    assert!(fetch::<Config>(&mut ctx, &e.config).await.is_revoked(&exec));
    send(&mut ctx, &[set_executor_ix(&o, &e.vault, &e.config, Pubkey::default())], &[&e.owner]).await.unwrap();
    assert_eq!(code(send(&mut ctx, &[set_executor_ix(&o, &e.vault, &e.config, exec)], &[&e.owner]).await), ours(E::InvalidExecutor));
}

#[tokio::test]
async fn admin_powers_are_admin_only_and_bounded() {
    let (mut ctx, e) = setup().await;
    let s = funded(&mut ctx).await;
    let r = send(&mut ctx, &[admin_ix(&s.pubkey(), &e.config, ix::AdminSetPausedAll { paused: true }.data())], &[&s]).await;
    assert_eq!(code(r), ours(E::NotAdmin));
    let r = send(&mut ctx, &[admin_ix(&s.pubkey(), &e.config, ix::AdminRevoke { key: s.pubkey() }.data())], &[&s]).await;
    assert_eq!(code(r), ours(E::NotAdmin));

    let a = e.admin.pubkey();
    send(&mut ctx, &[admin_ix(&a, &e.config, ix::AdminSetPausedAll { paused: true }.data())], &[&e.admin]).await.unwrap();
    assert!(fetch::<Config>(&mut ctx, &e.config).await.paused_all);
    for _ in 0..MAX_REVOKED {
        let k = Keypair::new().pubkey();
        send(&mut ctx, &[admin_ix(&a, &e.config, ix::AdminRevoke { key: k }.data())], &[&e.admin]).await.unwrap();
    }
    let r = send(&mut ctx, &[admin_ix(&a, &e.config, ix::AdminRevoke { key: Keypair::new().pubkey() }.data())], &[&e.admin]).await;
    assert_eq!(code(r), ours(E::RevokedListFull));
    // The admin cannot withdraw from a user's vault.
    ata(&mut ctx, &a, &e.mint).await;
    let r = send(&mut ctx, &[withdraw_ix(&a, &e.vault, &e.mint, &a, 1)], &[&e.admin]).await;
    assert_eq!(code(r), ours(E::NotOwner));
}

#[tokio::test]
async fn withdraw_never_blocked_and_owner_only() {
    let (mut ctx, e) = setup().await;
    let (o, a) = (e.owner.pubkey(), e.admin.pubkey());
    let exec = funded(&mut ctx).await;
    send(&mut ctx, &[set_policy_ix(&o, &e.vault, &e.config, policy())], &[&e.owner]).await.unwrap();
    send(&mut ctx, &[set_executor_ix(&o, &e.vault, &e.config, exec.pubkey())], &[&e.owner]).await.unwrap();

    // Executor and strangers cannot withdraw, also not to the owner.
    ata(&mut ctx, &exec.pubkey(), &e.mint).await;
    ata(&mut ctx, &o, &e.mint).await;
    let r = send(&mut ctx, &[withdraw_ix(&exec.pubkey(), &e.vault, &e.mint, &exec.pubkey(), 1)], &[&exec]).await;
    assert_eq!(code(r), ours(E::NotOwner));
    let r = send(&mut ctx, &[withdraw_ix(&exec.pubkey(), &e.vault, &e.mint, &o, 1)], &[&exec]).await;
    assert_eq!(code(r), ours(E::NotOwner));
    // The owner cannot send it to someone else's account: the destination must be the owner's own ATA.
    let other = Keypair::new().pubkey();
    let other_ata = ata(&mut ctx, &other, &e.mint).await;
    let mut w = withdraw_ix(&o, &e.vault, &e.mint, &o, 1);
    w.accounts[4].pubkey = other_ata;
    assert_eq!(code(send(&mut ctx, &[w], &[&e.owner]).await), Some(CONSTRAINT_TOKEN_OWNER));
    // Source must be a vault-owned account: a token account of the owner as "vault_token" is refused.
    let own = ata(&mut ctx, &o, &e.mint).await;
    let mut w = withdraw_ix(&o, &e.vault, &e.mint, &o, 1);
    w.accounts[3].pubkey = own;
    assert_eq!(code(send(&mut ctx, &[w], &[&e.owner]).await), Some(CONSTRAINT_TOKEN_OWNER));
    assert_eq!(code(send(&mut ctx, &[withdraw_ix(&o, &e.vault, &e.mint, &o, 0)], &[&e.owner]).await), ours(E::ZeroAmount));

    // Paused vault, paused config, revoked executor, expired policy: withdraw still works.
    send(&mut ctx, &[set_paused_ix(&o, &e.vault, &e.config, true)], &[&e.owner]).await.unwrap();
    send(&mut ctx, &[admin_ix(&a, &e.config, ix::AdminSetPausedAll { paused: true }.data())], &[&e.admin]).await.unwrap();
    send(&mut ctx, &[admin_ix(&a, &e.config, ix::AdminRevoke { key: exec.pubkey() }.data())], &[&e.admin]).await.unwrap();
    let mut c: Clock = ctx.banks_client.get_sysvar().await.unwrap();
    c.unix_timestamp = T0 + 60 * 86_400;
    ctx.set_sysvar(&c);
    send(&mut ctx, &[withdraw_ix(&o, &e.vault, &e.mint, &o, 400)], &[&e.owner]).await.unwrap();
    send(&mut ctx, &[withdraw_ix(&o, &e.vault, &e.mint, &o, 600)], &[&e.owner]).await.unwrap();
    assert_eq!(balance(&mut ctx, &own).await, 1_000);
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&e.vault, &e.mint)).await, 0);
    assert!(send(&mut ctx, &[withdraw_ix(&o, &e.vault, &e.mint, &o, 1)], &[&e.owner]).await.is_err());
}

#[tokio::test]
async fn withdraw_creates_owner_account_and_close_flow() {
    let (mut ctx, e) = setup().await;
    let o = e.owner.pubkey();
    let va = get_associated_token_address(&e.vault, &e.mint);
    let close = |signer: Pubkey| Instruction {
        program_id: ID,
        accounts: acc::CloseTokenAccount { owner: signer, vault: e.vault, vault_token: va, token_program: spl_token::ID }.to_account_metas(None),
        data: ix::CloseTokenAccount {}.data(),
    };
    assert_eq!(code(send(&mut ctx, &[close(o)], &[&e.owner]).await), ours(E::NotEmpty));
    // Without the owner's token account the withdraw fails; the app creates it idempotently in the same transaction.
    assert_eq!(code(send(&mut ctx, &[withdraw_ix(&o, &e.vault, &e.mint, &o, 1_000)], &[&e.owner]).await), Some(ACCOUNT_NOT_INITIALIZED));
    let create = spl_associated_token_account::instruction::create_associated_token_account_idempotent(&o, &o, &e.mint, &spl_token::ID);
    send(&mut ctx, &[create, withdraw_ix(&o, &e.vault, &e.mint, &o, 1_000)], &[&e.owner]).await.unwrap();
    assert_eq!(balance(&mut ctx, &get_associated_token_address(&o, &e.mint)).await, 1_000);
    let s = funded(&mut ctx).await;
    assert_eq!(code(send(&mut ctx, &[close(s.pubkey())], &[&s]).await), ours(E::NotOwner));
    send(&mut ctx, &[close(o)], &[&e.owner]).await.unwrap();
    assert!(ctx.banks_client.get_account(va).await.unwrap().is_none());

    let close_vault = |signer: Pubkey| Instruction {
        program_id: ID,
        accounts: acc::CloseVault { owner: signer, vault: e.vault }.to_account_metas(None),
        data: ix::CloseVault {}.data(),
    };
    assert_eq!(code(send(&mut ctx, &[close_vault(s.pubkey())], &[&s]).await), ours(E::NotOwner));
    send(&mut ctx, &[close_vault(o)], &[&e.owner]).await.unwrap();
    assert!(ctx.banks_client.get_account(e.vault).await.unwrap().is_none());
    // Using the closed vault now fails.
    let r = send(&mut ctx, &[set_paused_ix(&o, &e.vault, &e.config, true)], &[&e.owner]).await;
    assert_eq!(code(r), Some(ACCOUNT_NOT_INITIALIZED));
    let _ = e.mint_auth;
}
