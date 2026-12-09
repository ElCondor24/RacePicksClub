CREATE TABLE yh_password_credentials (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES yh_login_accounts(id),
  login_id TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL CHECK (length(salt) = 32),
  verifier TEXT NOT NULL CHECK (length(verifier) = 64),
  failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  failure_window_ms INTEGER NOT NULL DEFAULT 0
);

-- A credential change (including the initial switch from email) revokes
-- sessions. Membership is keyed by account_id and does not change.
CREATE TRIGGER yh_password_on_issue
AFTER INSERT ON yh_password_credentials
BEGIN
  DELETE FROM yh_login_sessions WHERE account_id = NEW.account_id;
  DELETE FROM yh_login_challenges WHERE account_id = NEW.account_id;
END;

CREATE TRIGGER yh_password_on_rotate
AFTER UPDATE OF salt, verifier, login_id ON yh_password_credentials
WHEN OLD.salt <> NEW.salt OR OLD.verifier <> NEW.verifier OR OLD.login_id <> NEW.login_id
BEGIN
  DELETE FROM yh_login_sessions WHERE account_id = OLD.account_id;
  DELETE FROM yh_login_challenges WHERE account_id = OLD.account_id;
END;

CREATE TRIGGER yh_password_on_revoke
AFTER DELETE ON yh_password_credentials
BEGIN
  DELETE FROM yh_login_sessions WHERE account_id = OLD.account_id;
  DELETE FROM yh_login_challenges WHERE account_id = OLD.account_id;
END;
