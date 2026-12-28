-- Private personal-finance tables. All names are prefixed to avoid collisions
-- with the existing Mofid private-account and market-research tables.
-- No personal values or credentials belong in this migration.

CREATE TABLE IF NOT EXISTS wealth_profile (
  profile_key TEXT PRIMARY KEY CHECK (profile_key = 'owner'),
  profile_json TEXT NOT NULL CHECK (json_valid(profile_json)),
  updated_at_ms INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS wealth_ledger (
  event_id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  occurred_at_ms INTEGER NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN (
    'INITIAL_FUNDING', 'WEEKLY_CONTRIBUTION', 'WITHDRAWAL',
    'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT', 'FEE'
  )),
  bucket TEXT NOT NULL CHECK (bucket IN (
    'emergency_reserve', 'mofid_bourse_accumulation',
    'tabdeal_crypto_accumulation', 'unallocated_cash'
  )),
  direction TEXT NOT NULL CHECK (direction IN ('IN', 'OUT')),
  amount_toman INTEGER NOT NULL CHECK (amount_toman > 0),
  source TEXT NOT NULL CHECK (source IN ('user_reported', 'reconciled', 'system')),
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wealth_ledger_occurred
  ON wealth_ledger (occurred_at_ms DESC, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_wealth_ledger_bucket
  ON wealth_ledger (bucket, occurred_at_ms DESC);

CREATE TABLE IF NOT EXISTS wealth_used_github_oidc_jti (
  jti TEXT PRIMARY KEY,
  expires_at_ms INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_wealth_oidc_expiry
  ON wealth_used_github_oidc_jti (expires_at_ms);