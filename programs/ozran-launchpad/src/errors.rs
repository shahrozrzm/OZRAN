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

/// Errors of the bonding-curve and locker instructions (own range so codes never collide with the sale's).
#[error_code(offset = 7000)]
pub enum CurveError {
    #[msg("Curve parameters are invalid")]
    InvalidCurveParams,
    #[msg("A fee above 1% is not allowed")]
    FeeTooHigh,
    #[msg("The token must have no mint authority and no freeze authority")]
    MintNotFixed,
    #[msg("Trading has not started")]
    TradingNotStarted,
    #[msg("The curve is not trading (graduated or migrated)")]
    NotTrading,
    #[msg("Amount must be positive")]
    ZeroAmount,
    #[msg("Fewer tokens or SOL than the minimum you accepted (slippage)")]
    Slippage,
    #[msg("Above the maximum buy per transaction")]
    MaxBuyExceeded,
    #[msg("Above the maximum sell per transaction")]
    MaxSellExceeded,
    #[msg("Above the per-wallet buy limit of the launch protection period")]
    ProtectionWalletLimit,
    #[msg("Above the maximum wallet holding")]
    MaxWalletExceeded,
    #[msg("One buy per wallet per slot during launch protection")]
    OneBuyPerSlot,
    #[msg("Selling is disabled during the launch protection period")]
    SellLocked,
    #[msg("The curve has no SOL to pay this sale")]
    InsufficientReserves,
    #[msg("The curve sold out")]
    SoldOut,
    #[msg("The curve has not graduated")]
    NotGraduated,
    #[msg("Liquidity was already migrated")]
    AlreadyMigrated,
    #[msg("Wrong AMM program or config")]
    WrongAmm,
    #[msg("Wrong pool accounts")]
    WrongPoolAccounts,
    #[msg("The liquidity is still locked")]
    StillLocked,
    #[msg("This curve burned its liquidity; there is nothing to withdraw")]
    LiquidityBurned,
    #[msg("Arithmetic overflow")]
    CurveMath,
    #[msg("Lock or vesting schedule is invalid")]
    InvalidSchedule,
    #[msg("Nothing to claim yet")]
    NothingToClaim,
    #[msg("The vault did not receive the full amount (transfer fee tokens are not supported)")]
    TransferFeeNotSupported,
    #[msg("Only the beneficiary may claim")]
    NotBeneficiary,
    // New errors go last: the numbers of the ones above are used by clients.
    #[msg("The platform fee can only go to OZRAN's treasury")]
    WrongTreasury,
}

impl From<crate::curve_math::MathError> for CurveError {
    fn from(e: crate::curve_math::MathError) -> Self {
        use crate::curve_math::MathError as M;
        match e {
            M::Overflow => CurveError::CurveMath,
            M::ZeroAmount => CurveError::ZeroAmount,
            M::SoldOut => CurveError::SoldOut,
            M::Insufficient => CurveError::InsufficientReserves,
        }
    }
}
