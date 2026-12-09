ALTER TABLE yh_password_credentials ADD COLUMN scheme TEXT NOT NULL DEFAULT 'generated_v1'
  CHECK (scheme IN ('generated_v1', 'scrypt_v1'));

CREATE TABLE yh_password_invitations (
  member_id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  issuer_member_id TEXT NOT NULL,
  login_id TEXT NOT NULL UNIQUE,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  expires_at INTEGER NOT NULL
);
CREATE INDEX yh_password_invitations_expiry ON yh_password_invitations (expires_at);
