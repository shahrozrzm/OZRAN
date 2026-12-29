//! Account checks around the swap CPI.

use crate::errors::VaultError;
use anchor_lang::prelude::*;
use anchor_lang::solana_program::program_option::COption;
use anchor_spl::token::spl_token::state::Account as SplAccount;
use anchor_lang::solana_program::program_pack::Pack;

const TOKEN_ACCOUNT_LEN: usize = 165;
/// Byte after the base layout that Token-2022 uses to mark an account with extensions (2 = token account).
const ACCOUNT_TYPE_TOKEN_ACCOUNT: u8 = 2;

/// Owner field of a token account (SPL Token or Token-2022), or None if `info` is not a token account.
pub fn token_account_owner(info: &AccountInfo) -> Option<Pubkey> {
    let is_spl = *info.owner == anchor_spl::token::ID;
    let is_2022 = *info.owner == anchor_spl::token_2022::ID;
    if !is_spl && !is_2022 {
        return None;
    }
    let data = info.try_borrow_data().ok()?;
    let is_account = data.len() == TOKEN_ACCOUNT_LEN
        || (is_2022 && data.len() > TOKEN_ACCOUNT_LEN && data[TOKEN_ACCOUNT_LEN] == ACCOUNT_TYPE_TOKEN_ACCOUNT);
    if !is_account {
        return None;
    }
    Pubkey::try_from(&data[32..64]).ok()
}

/// Every account handed to the swap that is a token account owned by the vault must be one of `allowed`.
pub fn fence(route: &[AccountInfo], vault: &Pubkey, allowed: [&Pubkey; 2]) -> Result<()> {
    for a in route {
        if token_account_owner(a).as_ref() == Some(vault) && !allowed.contains(&a.key) {
            return err!(VaultError::FenceViolation);
        }
    }
    Ok(())
}

/// Balance of a vault token account after the CPI, re-read from raw data. Fails if the account was closed, moved
/// to another owner or program, or left with a delegate or a close authority.
pub fn after(info: &AccountInfo, vault: &Pubkey, mint: &Pubkey) -> Result<u64> {
    require!(*info.owner == anchor_spl::token::ID, VaultError::AccountTampered);
    let data = info.try_borrow_data()?;
    let a = SplAccount::unpack(&data).map_err(|_| VaultError::AccountTampered)?;
    require!(a.owner == *vault && a.mint == *mint, VaultError::AccountTampered);
    require!(a.delegate == COption::None && a.close_authority == COption::None, VaultError::AccountTampered);
    require!(a.state == anchor_spl::token::spl_token::state::AccountState::Initialized, VaultError::AccountTampered);
    Ok(a.amount)
}
