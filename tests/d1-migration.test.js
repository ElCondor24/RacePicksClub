import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { adoptionStatements, LEGACY_READINESS } from "../scripts/migrate-d1.mjs";
import { initialSql } from "./helpers/d1-schema.js";

const inspect = (db) => new Map(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all()
  .map(({ name }) => [name, new Set(db.prepare(`PRAGMA table_info(${name})`).all().map((column) => column.name))]));

test("clean install ignores the old prototype; all seven cutoff triggers are installed", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE races (payload TEXT); INSERT INTO races VALUES ('untouched');");
    assert.deepEqual(adoptionStatements(inspect(db)), []);
    db.exec(initialSql);
    assert.equal(db.prepare("SELECT payload FROM races").get().payload, "untouched");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type = 'trigger'").get().n, 7);
    assert.deepEqual(adoptionStatements(inspect(db)), []);
  } finally {
    db.close();
  }
});

test("adoption adds only missing columns and preserves scores, balances and existing modes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(initialSql);
    db.exec(`
      DROP TRIGGER yh_guard_purchase_auto_budget;
      DROP TRIGGER yh_guard_purchase_mode_change;
      DROP INDEX yh_group_members_account;
      ALTER TABLE yh_group_members DROP COLUMN account_id;
      ALTER TABLE yh_group_members DROP COLUMN role;
      ALTER TABLE yh_group_members DROP COLUMN default_purchase_mode;
      ALTER TABLE yh_race_members DROP COLUMN auto_budget_pt;
      ALTER TABLE yh_race_members DROP COLUMN auto_write_token;
      ALTER TABLE yh_race_members DROP COLUMN purchase_mode;
      INSERT INTO yh_groups VALUES ('existing',1,'legacy_link'), ('protected',2,'login_required');
      INSERT INTO yh_group_members (id,group_id,name,sort_order,created_at,balance_pt,wallet_seeded)
      VALUES ('member','existing','Test',1,0,7210,1);
      INSERT INTO yh_races (id,group_id,title,horses_json,created_at,settled_at)
      VALUES ('old','existing','Past race','[]',0,1);
      INSERT INTO yh_race_scores
        (race_id,group_member_id,ticket_count,hit_count,grant_pt,carry_pt,bet_pt,gain_pt,total_pt,settled_at)
      VALUES ('old','member',1,0,5000,3210,1000,0,7210,1);
      INSERT INTO yh_race_members (id,race_id,name,sort_order,group_member_id,carry_pt)
      VALUES ('entry','old','Test',1,'member',3210);
    `);
    assert.deepEqual(Object.values(db.prepare(LEGACY_READINESS).get()), [0, 0, 0, 0]);
    const plan = adoptionStatements(inspect(db));
    assert.equal(plan.length, 7);
    db.exec(plan.join("\n"));
    db.exec(initialSql);
    assert.deepEqual(adoptionStatements(inspect(db)), []);
    assert.deepEqual(db.prepare("SELECT access_mode FROM yh_groups ORDER BY id").all().map(r => r.access_mode),
      ["legacy_link", "login_required"]);
    assert.deepEqual(Object.values(db.prepare(
      "SELECT balance_pt, wallet_seeded, account_id, role, default_purchase_mode FROM yh_group_members",
    ).get()), [7210, 1, null, "member", "auto"]);
    assert.deepEqual(Object.values(db.prepare(
      "SELECT carry_pt, total_pt FROM yh_race_scores",
    ).get()), [3210, 7210]);
    assert.throws(() => db.exec("UPDATE yh_race_members SET auto_budget_pt=100"), /PREDICTION_EDIT_CLOSED/);
  } finally {
    db.close();
  }
});

test("an incomplete legacy schema is not eligible for automatic adoption", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(initialSql);
    db.exec("ALTER TABLE yh_race_scores DROP COLUMN carry_pt");
    assert.throws(() => adoptionStatements(inspect(db)), /yh_race_scores\.carry_pt/);
  } finally {
    db.close();
  }
});
