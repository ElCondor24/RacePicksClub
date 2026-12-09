ALTER TABLE yh_login_accounts ADD COLUMN can_create_groups INTEGER NOT NULL DEFAULT 0 CHECK (can_create_groups IN (0,1));

ALTER TABLE yh_password_resets ADD COLUMN group_id TEXT;

ALTER TABLE yh_password_resets ADD COLUMN target_member_id TEXT;

ALTER TABLE yh_password_resets ADD COLUMN issuer_member_id TEXT;

ALTER TABLE yh_password_resets ADD COLUMN issuer_account_id TEXT;
