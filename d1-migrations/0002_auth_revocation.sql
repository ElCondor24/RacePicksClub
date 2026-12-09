CREATE INDEX IF NOT EXISTS yh_login_sessions_account ON yh_login_sessions(account_id);

-- Re-enabling an account must not restore any of its old credentials.
CREATE TRIGGER IF NOT EXISTS yh_revoke_login_credentials
AFTER UPDATE OF active, email ON yh_login_accounts
WHEN OLD.active <> NEW.active OR OLD.email <> NEW.email
BEGIN
  DELETE FROM yh_login_sessions WHERE account_id = OLD.id;
  DELETE FROM yh_login_challenges WHERE account_id = OLD.id;
END;
