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

const { updateDemoRace } = load("demo-race-creation", {});
const { demoRaceView } = load("demo-race-play", {});
function autoForm() {
  const input = form();
  input.set("autoEnabled", "on");
  for (const [key, value] of Object.entries({win:50,place:0,quinella:30,wide:20,exacta:0,trio:0,trifecta:0})) {
    input.set("rule_" + key, String(value));
  }
  return input;
}
test("browser demo uses the normal marks, auto allocation and one-way manual switch", () => {
  let d = addDemoRace(null, autoForm(), before);
  const action = (member, c) => { d = updateDemoRace(JSON.stringify(d), d.resetAt, 0, member, c, before); };
  const view = () => demoRaceView(readDemoDay(JSON.stringify(d), before).races[0], 0, []);
  action("A", {kind:"mark",num:1,mark:"◎"});
  action("A", {kind:"mark",num:2,mark:"○"});
  assert.equal(view().tickets.length, 3);
  assert.equal(view().members[0].remainingPt, 0);
  action("A", {kind:"budget", value:"1000"});
  assert.equal(view().members[0].remainingPt, 2000);
  action("A", {kind:"manual"});
  const initial = view().tickets;
  action("A", {kind:"mark",num:3,mark:"◎"});
  assert.deepEqual(view().tickets, initial);
  assert.deepEqual(view().picks[0].marks, {"2":"○","3":"◎"});
  action("B", {kind:"comment",comment:"練習コメント"});
  assert.equal(view().picks[1].comment, "練習コメント");
  action("A", {kind:"add",ticketType:"place",combos:["3"],pt:100});
  assert.equal(view().members[0].remainingPt, 1900);
  assert.throws(() => action("A", {kind:"add",ticketType:"place",combos:["3"],pt:100}), /登録済み/);
  assert.throws(() => action("A", {kind:"add",ticketType:"win",combos:["1","2"],pt:2000}), /残りPT/);
  action("A", {kind:"remove",ticketId:"A:place:3"});
  assert.deepEqual(view().tickets, initial);
  assert.throws(() => action("A", {kind:"budget",value:"1000"}), /自動/);
  assert.throws(() => action("C", {kind:"mark",num:2,mark:"△"}), /参加メンバー/);
  assert.throws(() => updateDemoRace(JSON.stringify(d),d.resetAt,0,"A",{kind:"comment",comment:"stale"},cutoff), /初期化/);
});
test("demo race changes stop exactly ten minutes before post time", () => {
  const now = Date.parse("2026-12-10T06:29:59.999Z");
  const data = form(now);
  data.set("csv", makeDemoSample(now).replace("2026-12-11", "2026-12-10"));
  let d = addDemoRace(null,data,now);
  d = updateDemoRace(JSON.stringify(d),d.resetAt,0,"A",{kind:"mark",num:1,mark:"◎"},now);
  for (const cmd of [{kind:"mark",num:1,mark:""}, {kind:"comment",comment:"x"}, {kind:"add",ticketType:"win",combos:["1"],pt:100}]) {
    assert.throws(() => updateDemoRace(JSON.stringify(d),d.resetAt,0,"A",cmd,now+1), /締切/);
  }
});
