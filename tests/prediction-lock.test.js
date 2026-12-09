import test from "node:test";
import { applyInitialSchema } from "./helpers/d1-schema.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { getPlatformProxy } from "wrangler";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
function load(name) {
  const source = readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(
    (id) => id.startsWith("./") ? load(id.slice(2)) : require(id), module, module.exports,
  );
  return module.exports;
}

const { isBeforeDeadline, DEADLINE_LEAD_MS } = load("deadline");
const { isPredictionClosedError } = load("prediction-lock");

test("prediction window is closed from the exact cutoff, including an unset start", () => {
  const startAt = 2_000_000_000_000;
  const cutoff = startAt - DEADLINE_LEAD_MS;
  assert.equal(isBeforeDeadline(startAt, cutoff - 1), true);
  assert.equal(isBeforeDeadline(startAt, cutoff), false);
  assert.equal(isBeforeDeadline(startAt, cutoff + 1), false);
  assert.equal(isBeforeDeadline(null, cutoff - 1), false);
});

test("D1 locks existing and new predictions and rolls back ticket edits after the cutoff", async () => {
  const proxy = await getPlatformProxy({ configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), persist: false, envFiles: [] });
  try {
    const db = proxy.env.DB;
    await applyInitialSchema(db);

    const now = Date.now();
    await db.prepare("INSERT INTO yh_races (id, group_id, title, horses_json, created_at, start_at_ms) VALUES ('race','group','race','[]',0,?)").bind(now + DEADLINE_LEAD_MS + 30_000).run();
    await db.prepare("INSERT INTO yh_picks VALUES ('race','member','{}','before',?)").bind(now).run();
    await db.prepare("UPDATE yh_picks SET marks_json=?, comment=? WHERE race_id=?").bind(JSON.stringify({"1":"◎"}), "saved", "race").run();
    await db.prepare("INSERT INTO yh_tickets VALUES ('ticket','race','member','win','1',100,'batch',0)").run();

    await db.prepare("UPDATE yh_races SET start_at_ms = ? WHERE id='race'").bind(now + DEADLINE_LEAD_MS - 1000).run();
    await assert.rejects(db.prepare("UPDATE yh_picks SET comment='late' WHERE race_id='race'").run(), isPredictionClosedError);
    await assert.rejects(db.prepare("INSERT INTO yh_picks VALUES ('race','new','{}','late',0)").run(), isPredictionClosedError);
    await assert.rejects(db.batch([
      db.prepare("INSERT INTO yh_groups VALUES ('rollback',0,'legacy_link')"),
      db.prepare("UPDATE yh_picks SET marks_json='{}' WHERE race_id='race'"),
    ]), isPredictionClosedError);
    assert.equal(await db.prepare("SELECT id FROM yh_groups WHERE id='rollback'").first(), null);
    await assert.rejects(db.prepare("DELETE FROM yh_tickets WHERE race_id='race'").run(), isPredictionClosedError);
    assert.deepEqual(await db.prepare("SELECT marks_json, comment FROM yh_picks").first(),
      { marks_json: '{"1":"◎"}', comment: "saved" });
    assert.equal(await db.prepare("SELECT combo FROM yh_tickets").first("combo"), "1");

    await db.prepare("UPDATE yh_races SET start_at_ms = NULL WHERE id='race'").run();
    await assert.rejects(db.prepare("UPDATE yh_picks SET comment='late' WHERE race_id='race'").run(), isPredictionClosedError);
    await db.prepare("UPDATE yh_races SET start_at_ms=?, settled_at=? WHERE id='race'").bind(now + DEADLINE_LEAD_MS + 30_000, now).run();
    await assert.rejects(db.prepare("UPDATE yh_picks SET comment='late' WHERE race_id='race'").run(), isPredictionClosedError);
  } finally {
    await proxy.dispose();
  }
});
