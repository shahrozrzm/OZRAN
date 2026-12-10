use anchor_lang::prelude::*;

#[error_code]
pub enum LaunchpadError {
    #[msg("Price must be a positive rate and every contribution must buy at least one token unit")]
    InvalidPrice,
    #[msg("Hard cap must be positive and at least the soft cap")]
    InvalidCaps,
    #[msg("Contribution limits are inconsistent")]
    InvalidLimits,
    #[msg("Sale schedule is invalid")]
    InvalidSchedule,
    #[msg("Vesting schedule is invalid")]
    InvalidVesting,
    #[msg("The sale has not started")]
    NotStarted,
    #[msg("The sale has ended")]
    Ended,
    #[msg("The sale is still running")]
    StillRunning,
    #[msg("The sale was cancelled")]
    Cancelled,
    #[msg("The sale is already finalized")]
    AlreadyFinalized,
    #[msg("The sale is not finalized")]
    NotFinalized,
    #[msg("The soft cap was not reached")]
    SoftCapNotReached,
    #[msg("The sale succeeded; refunds are not available")]
    RefundUnavailable,
    #[msg("Contribution is below the minimum")]
    BelowMinimum,
    #[msg("Contribution would exceed the hard cap")]
    ExceedsHardCap,
    #[msg("The hard cap has been reached")]
    HardCapReached,
    #[msg("Contribution would exceed the per-wallet limit")]
    ExceedsWalletLimit,
    #[msg("Nothing to claim yet")]
    NothingToClaim,
    #[msg("Already refunded")]
    AlreadyRefunded,
    #[msg("The sale token must not have a freeze authority: it could freeze the vault and block claims")]
    FreezableSaleToken,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Only the sale creator can do this")]
    Unauthorized,
    #[msg("A sale can only be cancelled before it is finalized")]
    CannotCancel,
    #[msg("Deposited tokens can only be reclaimed after a failed or cancelled sale")]
    ReclaimUnavailable,
    #[msg("Contributions to this sale are paused by its guardian")]
    ContributionsPaused,
    #[msg("Only the sale's guardian can do this")]
    NotGuardian,
    #[msg("The soft cap has been reached: the sale can no longer be cancelled")]
    CancelAfterSoftCap,
    #[msg("Surplus can only be swept after the sale is finalized or has failed")]
    SweepUnavailable,
    #[msg("Nothing to sweep: every token in the vaults is still owed to someone")]
    NothingToSweep,
    #[msg("This contribution still has funds or tokens to collect")]
    ContributionOpen,
    #[msg("Resume contributions before renouncing the guardian role")]
    RenounceWhilePaused,
}
