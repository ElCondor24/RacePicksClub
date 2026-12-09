import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./helpers/load-db.js";

const { addDemoRace, makeDemoSample, nextDemoReset, readDemoDay } = load("demo-race-creation", {});
const { parseRaceImportCsv } = load("race-import-csv", {});
const before = Date.parse("2026-12-09T17:59:59.999Z");
const cutoff = before + 1;

function form(now = before) {
  const input = new FormData();
  input.set("csv", makeDemoSample(now));
  input.set("grantPt", "3000");
  input.append("memberId", "A");
  input.append("memberId", "B");
  return input;
}

test("demo sample is fictional and uses a valid date even across New Year in JST", () => {
  const race = parseRaceImportCsv(makeDemoSample(Date.parse("2026-12-31T14:59:59Z")));
  assert.equal(race.raceDate, "2027-01-01");
  assert.match(race.title, /架空/);
  assert.equal(race.horses.length, 3);
});

test("practice records survive local reload only until 03:00 JST and are capped at three", () => {
  assert.equal(nextDemoReset(before), cutoff);
  assert.equal(nextDemoReset(cutoff), cutoff + 86_400_000);
  let raw = null;
  for (let i = 1; i <= 3; i++) {
    const result = addDemoRace(raw, form(), before);
    raw = JSON.stringify(result);
    assert.equal(readDemoDay(raw, before).races.length, i);
  }
  assert.throws(() => addDemoRace(raw, form(), before), /3件/);
  assert.deepEqual(readDemoDay(raw, cutoff).races, []);
  assert.equal(addDemoRace(raw, form(cutoff), cutoff).races.length, 1);
  assert.deepEqual(readDemoDay(null, before).races, []);
});

test("practice creation rejects malformed CSV, unknown participants and invalid allocation", () => {
  let input = form();
  input.set("csv", "malformed");
  assert.throws(() => addDemoRace(null, input, before));
  input = form();
  input.append("memberId", "production-member");
  assert.throws(() => addDemoRace(null, input, before), /参加メンバー/);
  input = form();
  input.set("grantPt", "101");
  assert.throws(() => addDemoRace(null, input, before), /付与PT/);
  input = form();
  input.set("autoEnabled", "on");
  for (const [key, value] of Object.entries({win:50,place:0,quinella:30,wide:20,exacta:0,trio:0,trifecta:0})) {
    input.set("rule_" + key, String(value));
  }
  assert.equal(addDemoRace(null, input, before).races[0].autoRules.win, 50);
  input.set("rule_win", "99");
  assert.throws(() => addDemoRace(null, input, before), /100%/);
  assert.deepEqual(readDemoDay('{"resetAt":'+cutoff+',"races":[{"invalid":1}]}', before).races, []);
});
