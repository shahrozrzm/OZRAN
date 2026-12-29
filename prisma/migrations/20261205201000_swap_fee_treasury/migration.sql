-- The swap fee goes to the same treasury the token-creation fee already uses (set by an admin).
-- Only fills an empty treasury; an admin's own choice is never overwritten.
UPDATE "PlatformFee"
SET "treasury" = (
  SELECT "treasury" FROM "PlatformFee"
  WHERE "key" IN ('token_creation:mainnet', 'token_creation') AND "treasury" IS NOT NULL AND "treasury" <> ''
  ORDER BY ("key" = 'token_creation:mainnet') DESC
  LIMIT 1
), "updatedAt" = NOW()
WHERE "key" = 'trading_bps:mainnet' AND ("treasury" IS NULL OR "treasury" = '');
