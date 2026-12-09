use anchor_lang::prelude::*;

#[error_code]
pub enum VaultError {
    #[msg("Only the vault owner may do this")]
    NotOwner,
    #[msg("Only the config admin may do this")]
    NotAdmin,
    #[msg("Policy is invalid")]
    InvalidPolicy,
    #[msg("Expiry must be in the future and at most 30 days ahead")]
    InvalidExpiry,
    #[msg("Executor key is not allowed")]
    InvalidExecutor,
    #[msg("Revoked list is full")]
    RevokedListFull,
    #[msg("Swap programs are invalid")]
    InvalidSwapPrograms,
    #[msg("Amount must be positive")]
    ZeroAmount,
    #[msg("The vault still has open positions")]
    OpenPositions,
    #[msg("Token account is not empty")]
    NotEmpty,
    #[msg("Arithmetic overflow")]
    MathOverflow,
}
