-- The per-member budget looks up ticket spend across that member's races.
CREATE INDEX IF NOT EXISTS yh_tickets_member_race ON yh_tickets(group_member_id, race_id);
