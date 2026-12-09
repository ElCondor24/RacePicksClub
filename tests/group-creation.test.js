import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import { issuePassword } from "../src/lib/password-credentials.mjs";
import { applyInitialSchema } from "./helpers/d1-schema.js";
import { load } from "./helpers/load-db.js";

test("one account creates either group type without changing credentials or existing groups", async () => {
  const proxy = await getPlatformProxy({
    configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), persist: false, envFiles: [],
  });
  try {
    const db = load("db", proxy);
    const raw = proxy.env.DB;
    await applyInitialSchema(raw);
    const migration = readFileSync(new URL("../d1-migrations/0004_password_login.sql", import.meta.url), "utf8");
    await raw.batch(migration.trim().split(/;\n\n/).map(sql => raw.prepare(sql)));
    const roleMigration = readFileSync(new URL("../d1-migrations/0007_group_authorization.sql", import.meta.url), "utf8");
    const resets = readFileSync(new URL("../d1-migrations/0006_password_resets.sql", import.meta.url), "utf8");
    await raw.batch(resets.trim().split(/;\n\n/).map(sql => raw.prepare(sql)));
    await raw.batch(roleMigration.trim().split(/;\n\n/).map(sql => raw.prepare(sql)));
    const { salt, verifier } = issuePassword();
    await raw.batch([
      raw.prepare("INSERT INTO yh_groups (id,created_at,access_mode) VALUES ('existing',0,'legacy_link')"),
      raw.prepare("INSERT INTO yh_login_accounts (id,email,display_name) VALUES ('owner','password-only:owner','作成者')"),
      raw.prepare("INSERT INTO yh_login_accounts (id,email,display_name) VALUES ('old','old@example.test','未発行の利用者')"),
      raw.prepare("INSERT INTO yh_password_credentials (account_id,login_id,salt,verifier) VALUES ('owner','owner',?,?)").bind(salt, verifier),
    ]);

    await assert.rejects(db.createGroup("owner", "login_required"), /権限/);
    await assert.rejects(db.createGroup("owner", "legacy_link"), /権限/);
    await raw.prepare("UPDATE yh_login_accounts SET can_create_groups=1 WHERE id='owner'").run();
    const locked = await db.createGroup("owner", "login_required");
    const linked = await db.createGroup("owner", "legacy_link");
    const read = (id) => raw.prepare(
      `SELECT g.access_mode,m.account_id,m.role,m.id AS member_id
       FROM yh_groups g JOIN yh_group_members m ON m.group_id=g.id WHERE g.id=?`,
    ).bind(id).first();
    const first = await read(locked), second = await read(linked);
    assert.equal(first.access_mode, "login_required");
    assert.equal(second.access_mode, "legacy_link");
    assert.equal(first.account_id, "owner");
    assert.equal(second.account_id, "owner");
    assert.equal(first.role, "admin");
    assert.equal(second.role, "admin");
    assert.notEqual(first.member_id, second.member_id);
    assert.deepEqual(await raw.prepare("SELECT login_id,salt,verifier FROM yh_password_credentials").first(), {
      login_id: "owner", salt, verifier,
    });
    assert.equal(await raw.prepare("SELECT access_mode FROM yh_groups WHERE id='existing'").first("access_mode"), "legacy_link");
    await assert.rejects(db.createGroup("old", "legacy_link"), /権限/);
    await assert.rejects(db.createGroup("owner", "unknown-mode"));
    await raw.prepare("UPDATE yh_login_accounts SET active=0 WHERE id='owner'").run();
    await assert.rejects(db.createGroup("owner", "login_required"), /権限/);
    assert.equal(await raw.prepare("SELECT COUNT(*) AS n FROM yh_groups").first("n"), 3);
    assert.equal(await raw.prepare("SELECT COUNT(*) AS n FROM yh_group_members").first("n"), 2);
  } finally { await proxy.dispose(); }
});
