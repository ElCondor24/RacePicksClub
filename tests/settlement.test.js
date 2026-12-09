import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { getPlatformProxy } from "wrangler";

const require = createRequire(import.meta.url);
const modules = new Map();
function load(name) {
  if (modules.has(name)) return modules.get(name);
  const source = readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(
    (id) => id.startsWith("./") ? load(id.slice(2)) : require(id), module, module.exports,
  );
  modules.set(name, module.exports);
  return module.exports;
}

const { canRegisterResult } = load("deadline");
const { parseResultCsv } = load("parse-result-csv");
const { commitSettlement, ALREADY_SETTLED } = load("settlement");

test("settlement is available only at or after the scheduled race start", () => {
  assert.equal(canRegisterResult(1000, 999), false);
  assert.equal(canRegisterResult(1000, 1000), true);
  assert.equal(canRegisterResult(null, 1000), false);
});

test("result CSV accepts quoted amounts and distinct dead-heat payouts; rejects corrupt rows", () => {
  const csv = '着順,1,2,3\n単勝,1,"1,240円"\n単勝,2,450\nワイド,1-2,320';
  assert.deepEqual(parseResultCsv(csv, [1, 2, 3]).gains.gains.win, { "1": 1240, "2": 450 });
  for (const row of ["単勝,1,500", "単勝,4,500", "馬連,2-2,500", "複勝,1,9007199254740992",
    "複勝,1,-1", "複勝,1,1.5", "複勝,1,", "着順,1,2,2"]) {
    assert.throws(() => parseResultCsv(`${csv}\n${row}`, [1, 2, 3]), /結果CSV/);
  }
  assert.throws(() => parseResultCsv("ワイド,1-2,320\nワイド,2-1,330"), /重複/);
});

test("simultaneous settlements allow exactly one score and balance update", async () => {
  const proxy = await getPlatformProxy({
    configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)),
    persist: false, envFiles: [],
  });
  try {
    const db = proxy.env.DB;
    for (const sql of [
      "CREATE TABLE races (id TEXT PRIMARY KEY, group_id TEXT, archived INTEGER DEFAULT 0, settled_at INTEGER, start_at_ms INTEGER, gains_json TEXT, results_json TEXT, settlement_token TEXT)",
      "CREATE TABLE race_scores (race_id TEXT, group_member_id TEXT, ticket_count INTEGER, hit_count INTEGER, carry_pt INTEGER, grant_pt INTEGER, bet_pt INTEGER, gain_pt INTEGER, total_pt INTEGER, settled_at INTEGER, PRIMARY KEY(race_id, group_member_id))",
      "CREATE TABLE group_members (id TEXT PRIMARY KEY, group_id TEXT, balance_pt INTEGER NOT NULL)",
      "INSERT INTO races (id, group_id, start_at_ms) VALUES ('race','group',500), ('future','group',2000)",
      "INSERT INTO group_members VALUES ('member','group',100)",
    ]) await db.prepare(sql).run();
    const gains = { base: 100, order: [], gains: {} };
    const scores = [{ memberId: "member", name: "試験", ticketCount: 1, hitCount: 1, carryPt: 100, grantPt: 3000, betPt: 1500, gainPt: 2500, totalPt: 4100 }];
    const input = { raceId: "race", groupId: "group", gains, results: null, scores, now: 1000 };
    const outcomes = await Promise.allSettled([commitSettlement(db, input), commitSettlement(db, input)]);
    assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1);
    assert.equal(outcomes.find((outcome) => outcome.status === "rejected").reason.message, ALREADY_SETTLED);
    assert.equal(await db.prepare("SELECT count(*) AS count FROM race_scores").first("count"), 1);
    assert.equal(await db.prepare("SELECT balance_pt FROM group_members WHERE id='member'").first("balance_pt"), 4100);
    await assert.rejects(commitSettlement(db, { ...input, raceId: "future" }), { message: ALREADY_SETTLED });
    assert.equal(await db.prepare("SELECT balance_pt FROM group_members WHERE id='member'").first("balance_pt"), 4100);
  } finally {
    await proxy.dispose();
  }
});
