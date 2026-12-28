-- One-use GitHub OIDC token IDs for the authenticated EOD collector.
CREATE TABLE IF NOT EXISTS iran_used_github_oidc_jti (
  jti TEXT PRIMARY KEY,
  expires_at_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_iran_used_github_oidc_jti_expiry
  ON iran_used_github_oidc_jti(expires_at_ms);
