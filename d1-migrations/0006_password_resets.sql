CREATE TABLE yh_password_resets (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES yh_login_accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash)=64),
  expires_at INTEGER NOT NULL
);

CREATE INDEX yh_password_resets_expiry ON yh_password_resets(expires_at);

CREATE TRIGGER yh_reset_token_on_password_change
AFTER UPDATE OF salt, verifier, login_id, scheme ON yh_password_credentials
WHEN OLD.salt <> NEW.salt OR OLD.verifier <> NEW.verifier OR OLD.login_id <> NEW.login_id OR OLD.scheme <> NEW.scheme
BEGIN DELETE FROM yh_password_resets WHERE account_id=NEW.account_id; END;

CREATE TRIGGER yh_reset_token_on_credential_revoke
AFTER DELETE ON yh_password_credentials
BEGIN DELETE FROM yh_password_resets WHERE account_id=OLD.account_id; END;

CREATE TRIGGER yh_reset_token_on_deactivate
AFTER UPDATE OF active ON yh_login_accounts WHEN NEW.active=0
BEGIN DELETE FROM yh_password_resets WHERE account_id=NEW.id; END;
