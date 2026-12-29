-- Turn on the OZRAN swap fee on Mainnet at 0.30% (30 bps), as decided by the operator.
-- Treasury is left NULL so the configured PLATFORM_FEE_TREASURY is used. If an admin already set this fee,
-- their value is kept. Admins change or disable it at any time in Admin → Fees (capped at 1%).
INSERT INTO "PlatformFee" ("id", "key", "network", "bps", "treasury", "enabled", "updatedAt")
VALUES ('fee_trading_bps_mainnet', 'trading_bps:mainnet', 'mainnet', 30, NULL, true, NOW())
ON CONFLICT ("key") DO NOTHING;
