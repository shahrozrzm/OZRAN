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
    #[msg("Signer is not this vault's executor, or the executor is revoked")]
    NotExecutor,
    #[msg("Execution is paused")]
    ExecutionPaused,
    #[msg("Automation has expired")]
    Expired,
    #[msg("Signal is too old or in the future")]
    StaleSignal,
    #[msg("Swap program is not allowed by the config")]
    NotSwapProgram,
    #[msg("Token is not allowed by the policy's mint rules")]
    MintNotAllowed,
    #[msg("Trade exceeds the policy's limits")]
    OverLimit,
    #[msg("The route passes a vault token account other than the two being swapped")]
    FenceViolation,
    #[msg("The swap spent more than allowed")]
    OverSpent,
    #[msg("The swap returned less than the minimum")]
    MinOutNotMet,
    #[msg("A vault token account was changed in a way that is not allowed")]
    AccountTampered,
    #[msg("Receipt is too new to close")]
    ReceiptTooNew,
    #[msg("Automated sells are off, or today's sell count is used up")]
    SellsOff,
    #[msg("Nothing to sell: no automated position for this token")]
    NoPosition,
    #[msg("Share must be between 1 and 10000 basis points")]
    InvalidShare,
    #[msg("The sale would return less than the owner's sell floor")]
    FloorNotMet,
    #[msg("The fee is above the 1 % ceiling, or the treasury is not set")]
    InvalidFee,
    #[msg("The config's fee is higher than the owner accepted")]
    FeeNotAccepted,
    #[msg("Self-exit floor is out of range")]
    InvalidTerms,
    #[msg("Self-exits are off for this vault")]
    ExitsOff,
}
