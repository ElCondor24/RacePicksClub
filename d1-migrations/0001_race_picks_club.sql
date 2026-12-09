CREATE TABLE IF NOT EXISTS yh_login_accounts (
    id TEXT PRIMARY KEY NOT NULL, email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
  );

CREATE TABLE IF NOT EXISTS yh_login_challenges (
    token_hash TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL REFERENCES yh_login_accounts(id),
    code_mac TEXT NOT NULL, issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, consumed INTEGER NOT NULL DEFAULT 0
  );

CREATE INDEX IF NOT EXISTS yh_login_challenges_account_time ON yh_login_challenges(account_id, issued_at);

CREATE INDEX IF NOT EXISTS yh_login_challenges_time ON yh_login_challenges(issued_at);

CREATE TABLE IF NOT EXISTS yh_login_sessions (
    token_hash TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL REFERENCES yh_login_accounts(id),
    expires_at INTEGER NOT NULL
  );

CREATE INDEX IF NOT EXISTS yh_login_sessions_expiry ON yh_login_sessions(expires_at);

CREATE TABLE IF NOT EXISTS yh_groups (
    id TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    access_mode TEXT NOT NULL DEFAULT 'legacy_link' CHECK (access_mode IN ('legacy_link', 'login_required'))
  );

CREATE TABLE IF NOT EXISTS yh_races (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    race_date TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    venue TEXT NOT NULL DEFAULT '',
    race_number TEXT NOT NULL DEFAULT '',
    distance TEXT NOT NULL DEFAULT '',
    start_at TEXT NOT NULL DEFAULT '',
    horses_json TEXT NOT NULL,
    results_json TEXT,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    auto_rules_json TEXT NOT NULL DEFAULT '{"quinella":60,"wide":40}',
    start_at_ms INTEGER,
    max_points INTEGER NOT NULL DEFAULT 50,
    max_bet_pt INTEGER,
    pt_step INTEGER NOT NULL DEFAULT 100,
    gains_json TEXT,
    settled_at INTEGER,
    settlement_token TEXT
  );

CREATE TABLE IF NOT EXISTS yh_race_members (
    id TEXT PRIMARY KEY,
    race_id TEXT NOT NULL,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    auto_budget_pt INTEGER CHECK (auto_budget_pt IS NULL OR auto_budget_pt > 0),
    auto_write_token TEXT,
    purchase_mode TEXT CHECK(purchase_mode IN ('auto','manual')),
    group_member_id TEXT,
    carry_pt INTEGER NOT NULL DEFAULT 0
  );

CREATE TABLE IF NOT EXISTS yh_picks (
    race_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    marks_json TEXT NOT NULL DEFAULT '{}',
    comment TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (race_id, member_id)
  );

CREATE TABLE IF NOT EXISTS yh_group_members (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    balance_pt INTEGER NOT NULL DEFAULT 0,
    wallet_seeded INTEGER NOT NULL DEFAULT 0,
    account_id TEXT REFERENCES yh_login_accounts(id),
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
    default_purchase_mode TEXT NOT NULL DEFAULT 'auto' CHECK(default_purchase_mode IN ('auto','manual'))
  );

CREATE TABLE IF NOT EXISTS yh_tickets (
    id TEXT PRIMARY KEY,
    race_id TEXT NOT NULL,
    group_member_id TEXT NOT NULL,
    ticket_type TEXT NOT NULL,
    combo TEXT NOT NULL,
    bet_pt INTEGER NOT NULL,
    batch_id TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

CREATE TABLE IF NOT EXISTS yh_race_scores (
    race_id TEXT NOT NULL,
    group_member_id TEXT NOT NULL,
    ticket_count INTEGER NOT NULL,
    hit_count INTEGER NOT NULL,
    grant_pt INTEGER NOT NULL DEFAULT 0,
    carry_pt INTEGER NOT NULL DEFAULT 0,
    bet_pt INTEGER NOT NULL,
    gain_pt INTEGER NOT NULL,
    total_pt INTEGER NOT NULL,
    settled_at INTEGER NOT NULL,
    PRIMARY KEY (race_id, group_member_id)
  );

CREATE INDEX IF NOT EXISTS idx_races_group ON yh_races(group_id, created_at);

CREATE INDEX IF NOT EXISTS idx_race_members_race ON yh_race_members(race_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_group_members_name ON yh_group_members(group_id, name);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tickets_uniq ON yh_tickets(race_id, group_member_id, ticket_type, combo);

CREATE INDEX IF NOT EXISTS idx_tickets_race ON yh_tickets(race_id);

CREATE INDEX IF NOT EXISTS idx_race_scores_member ON yh_race_scores(group_member_id, settled_at);

CREATE UNIQUE INDEX IF NOT EXISTS yh_group_members_account ON yh_group_members(group_id, account_id) WHERE account_id IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS yh_guard_prediction_insert
BEFORE INSERT ON yh_picks
WHEN NOT EXISTS (
  SELECT 1 FROM yh_races r WHERE r.id=NEW.race_id AND r.archived=0
    AND r.settled_at IS NULL AND r.start_at_ms IS NOT NULL
    AND CAST(strftime('%s','now') AS INTEGER)*1000
        + CAST(substr(strftime('%f','now'),4,3) AS INTEGER) < r.start_at_ms-600000
)
BEGIN SELECT RAISE(ABORT, 'PREDICTION_EDIT_CLOSED'); END;

CREATE TRIGGER IF NOT EXISTS yh_guard_prediction_update
BEFORE UPDATE OF marks_json, comment, updated_at ON yh_picks
WHEN NOT EXISTS (
  SELECT 1 FROM yh_races r WHERE r.id=NEW.race_id AND r.archived=0
    AND r.settled_at IS NULL AND r.start_at_ms IS NOT NULL
    AND CAST(strftime('%s','now') AS INTEGER)*1000
        + CAST(substr(strftime('%f','now'),4,3) AS INTEGER) < r.start_at_ms-600000
)
BEGIN SELECT RAISE(ABORT, 'PREDICTION_EDIT_CLOSED'); END;

CREATE TRIGGER IF NOT EXISTS yh_guard_purchase_ticket_insert
BEFORE INSERT ON yh_tickets
WHEN NOT EXISTS (
  SELECT 1 FROM yh_races r WHERE r.id=NEW.race_id AND r.archived=0
    AND r.settled_at IS NULL AND r.start_at_ms IS NOT NULL
    AND CAST(strftime('%s','now') AS INTEGER)*1000
        + CAST(substr(strftime('%f','now'),4,3) AS INTEGER) < r.start_at_ms-600000
)
BEGIN SELECT RAISE(ABORT, 'PREDICTION_EDIT_CLOSED'); END;

CREATE TRIGGER IF NOT EXISTS yh_guard_purchase_ticket_delete
BEFORE DELETE ON yh_tickets
WHEN NOT EXISTS (
  SELECT 1 FROM yh_races r WHERE r.id=OLD.race_id AND r.archived=0
    AND r.settled_at IS NULL AND r.start_at_ms IS NOT NULL
    AND CAST(strftime('%s','now') AS INTEGER)*1000
        + CAST(substr(strftime('%f','now'),4,3) AS INTEGER) < r.start_at_ms-600000
)
BEGIN SELECT RAISE(ABORT, 'PREDICTION_EDIT_CLOSED'); END;

CREATE TRIGGER IF NOT EXISTS yh_guard_purchase_ticket_change
BEFORE UPDATE ON yh_tickets
WHEN NOT EXISTS (
  SELECT 1 FROM yh_races r WHERE r.id=OLD.race_id AND r.archived=0
    AND r.settled_at IS NULL AND r.start_at_ms IS NOT NULL
    AND CAST(strftime('%s','now') AS INTEGER)*1000
        + CAST(substr(strftime('%f','now'),4,3) AS INTEGER) < r.start_at_ms-600000
)
BEGIN SELECT RAISE(ABORT, 'PREDICTION_EDIT_CLOSED'); END;

CREATE TRIGGER IF NOT EXISTS yh_guard_purchase_mode_change
BEFORE UPDATE OF purchase_mode ON yh_race_members
WHEN NOT EXISTS (
  SELECT 1 FROM yh_races r WHERE r.id=OLD.race_id AND r.archived=0
    AND r.settled_at IS NULL AND r.start_at_ms IS NOT NULL
    AND CAST(strftime('%s','now') AS INTEGER)*1000
        + CAST(substr(strftime('%f','now'),4,3) AS INTEGER) < r.start_at_ms-600000
)
BEGIN SELECT RAISE(ABORT, 'PREDICTION_EDIT_CLOSED'); END;

CREATE TRIGGER IF NOT EXISTS yh_guard_purchase_auto_budget
BEFORE UPDATE OF auto_budget_pt, auto_write_token ON yh_race_members
WHEN NOT EXISTS (
  SELECT 1 FROM yh_races r WHERE r.id=OLD.race_id AND r.archived=0
    AND r.settled_at IS NULL AND r.start_at_ms IS NOT NULL
    AND CAST(strftime('%s','now') AS INTEGER)*1000
        + CAST(substr(strftime('%f','now'),4,3) AS INTEGER) < r.start_at_ms-600000
)
BEGIN SELECT RAISE(ABORT, 'PREDICTION_EDIT_CLOSED'); END;
