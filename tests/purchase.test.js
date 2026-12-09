import test from "node:test";
import { applyInitialSchema } from "./helpers/d1-schema.js";
import { load } from "./helpers/load-db.js";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";

test("manual switching is per participant and race, preserves tickets and respects cutoff", async () => {
  const proxy = await getPlatformProxy({ configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), persist: false, envFiles: [] });
  try {
    const db = load("db", proxy);
    // Existing group with its original link-only shape.
    const groupId = "legacy-group";
    await applyInitialSchema(proxy.env.DB);
    await proxy.env.DB.prepare("INSERT INTO yh_groups (id, created_at) VALUES (?,?)").bind(groupId,Date.now()).run();
    const alice = await db.addGroupMember(groupId, "アリス");
    const bob = await db.addGroupMember(groupId, "ボブ");
    const raceDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const input = { groupId, raceDate, startAt: "15:00", title: "テスト",
      venue: "中京", raceNumber: "11R", distance: "1800m",
      memberIds: [alice, bob], newNames: [], grantPt: 300,
      horses: [
        { waku: 1, num: 1, name: "サンプルA", jockey: "" },
        { waku: 2, num: 2, name: "サンプルB", jockey: "" },
      ],
      autoRules: { win: 100 },
    };
    const raceId = await db.createRace(input);
    const target = { groupId, raceId, memberId: alice };
    const other = { groupId, raceId, memberId: bob };
    const read = () => db.getRace(groupId, raceId);
    const mine = async () => (await read()).tickets.filter((t) => t.memberId === alice);
    const mode = async () => (await read()).members.find((m) => m.id === alice).purchaseMode;
    await db.updatePredictionMark(target, 1, "◎");
    await db.updatePredictionMark(target, 2, "○");
    await db.updatePredictionMark(other, 2, "◎");
    assert.equal((await mine()).length, 1);
    const fromAuto = await mine();
    await db.switchToManualPurchase(target);
    await db.switchToManualPurchase(target);
    assert.equal(await mode(), "manual");
    assert.deepEqual(await mine(), fromAuto);
    await assert.rejects(db.setAutoPurchaseBudget(target, "100"), /自動配分を利用できません/);
    assert.equal((await read()).tickets.filter((t) => t.memberId === bob).length, 1);
    await db.removeManualTicket(target, fromAuto[0].id);

    await assert.rejects(db.addManualTickets(target, "wide", ["1-3"], 100), /馬番/);
    await assert.rejects(db.addManualTickets(target, "wide", ["1-1"], 100), /重複/);
    await assert.rejects(db.addManualTickets(target, "win", ["1"], 125), /単位/);
    await db.addManualTickets(target, "quinella", ["1-2"], 200);
    await assert.rejects(db.addManualTickets(target, "quinella", ["1-2"], 100), /重複した買い目/);
    await assert.rejects(db.addManualTickets(target, "win", ["1"], 200), /残りPT/);
    const concurrent = await Promise.allSettled([
      db.addManualTickets(target, "win", ["1"], 100),
      db.addManualTickets(target, "win", ["2"], 100),
    ]);
    assert.equal(concurrent.filter((outcome) => outcome.status === "fulfilled").length, 1);
    await db.updatePredictionMark(target, 2, "◎");
    assert.equal((await mine()).length, 2);
    assert.equal((await mine()).find((t) => t.ticketType === "quinella").combo, "1-2");
    assert.equal((await read()).picks.find((p) => p.memberId === alice).marks["2"], "◎");

    const stolen = (await read()).tickets.find((t) => t.memberId === bob);
    await assert.rejects(db.removeManualTicket(target, stolen.id), /見つからない/);
    await db.removeManualTicket(target, (await mine())[0].id);
    assert.equal((await mine()).length, 1);
    await proxy.env.DB.prepare("UPDATE yh_group_members SET default_purchase_mode='manual' WHERE id=?")
      .bind(alice).run();
    const second = await db.createRace(input);
    const secondBundle = await db.getRace(groupId, second);
    assert.equal(secondBundle.members.find((m) => m.id === alice).purchaseMode, "auto");
    assert.equal(secondBundle.members.find((m) => m.id === bob).purchaseMode, "auto");

    const disabled = await db.createRace({ ...input, autoRules: null });
    const disabledTarget = { groupId, raceId: disabled, memberId: bob };
    assert.equal((await db.getRace(groupId, disabled)).members.find((m) => m.id === bob).purchaseMode, "manual");
    await assert.rejects(db.setAutoPurchaseBudget(disabledTarget, "100"), /自動配分を利用できません/);
    await db.addManualTickets(disabledTarget, "win", ["1"], 100);

    const updated = (await mine())[0];
    await proxy.env.DB.prepare("UPDATE yh_races SET start_at_ms=? WHERE id=?").bind(Date.now(), raceId).run();
    await assert.rejects(db.removeManualTicket(target, updated.id), /締切/);
    await assert.rejects(db.switchToManualPurchase(target), /締切/);
    await assert.rejects(proxy.env.DB.prepare("DELETE FROM yh_tickets WHERE id=?").bind(updated.id).run(), /PREDICTION_EDIT_CLOSED/);
    assert.equal((await mine()).length, 1);
  } finally {
    await proxy.dispose();
  }
});

test("automatic points use carryover, only reserve available spend, and lock at cutoff", async () => {
  const proxy = await getPlatformProxy({ configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), persist: false, envFiles: [] });
  try {
    const db = load("db", proxy);
    const groupId = "carryover-group";
    await applyInitialSchema(proxy.env.DB);
    await proxy.env.DB.prepare("INSERT INTO yh_groups (id, created_at) VALUES (?,?)").bind(groupId,Date.now()).run();
    const memberId = await db.addGroupMember(groupId, "アリス");
    const bob = await db.addGroupMember(groupId, "ボブ");
    await proxy.env.DB.prepare("UPDATE yh_group_members SET balance_pt=500, wallet_seeded=1 WHERE id=?").bind(memberId).run();
    const raceDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const input = { groupId, raceDate, startAt: "15:00", title: "テスト",
      venue: "中京", raceNumber: "11R", distance: "1800m", memberIds: [memberId,bob], newNames: [],
      grantPt: 300, horses: [
        { waku: 1, num: 1, name: "サンプルA", jockey: "" },
        { waku: 2, num: 2, name: "サンプルB", jockey: "" },
      ],
      autoRules: { win: 100 },
    };
    const make = async () => ({ groupId, raceId: await db.createRace(input), memberId });
    const [one,two,three] = [await make(),await make(),await make()];
    const bundle = (target) => db.getRace(groupId, target.raceId);
    const mine = async (target) => (await bundle(target)).tickets.filter((t) => t.memberId === memberId);
    const participant = async (target) => (await bundle(target)).members.find((m) => m.id === memberId);
    await db.updatePredictionMark(one, 1, "◎");
    assert.equal((await mine(one))[0].betPt, 300);
    assert.equal((await participant(one)).purchaseLimitPt, 800);
    assert.equal((await participant(one)).autoBudgetPt, null);
    await assert.rejects(db.setAutoPurchaseBudget(one, "650"), /単位/);
    await assert.rejects(db.setAutoPurchaseBudget(one, "900"), /上限/);
    assert.equal((await mine(one))[0].betPt, 300);
    await db.setAutoPurchaseBudget(one, "600");
    assert.equal((await participant(one)).autoBudgetPt, 600);
    assert.equal((await mine(one))[0].betPt, 600);
    assert.equal((await participant(two)).purchaseLimitPt, 500);
    assert.equal((await participant(one)).remainingPt, 200);
    await db.updatePredictionMark(one, 2, "◎");
    assert.equal((await mine(one))[0].combo, "2");
    assert.equal((await mine(one))[0].betPt, 600);

    await db.setAutoPurchaseBudget(two, "500");
    assert.equal((await mine(two)).length, 0, "budget can be set before marks");
    await db.setAutoPurchaseBudget(three, "500");
    const results = await Promise.allSettled([
      db.updatePredictionMark(two, 1, "◎"),
      db.updatePredictionMark(three, 1, "◎"),
    ]);
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
    const failed = results[0].status === "rejected" ? two : three;
    assert.equal((await mine(failed)).length, 0);
    assert.equal((await bundle(failed)).picks.find((p) => p.memberId === memberId), undefined);

    await db.setAutoPurchaseBudget(one, "");
    assert.equal((await participant(one)).autoBudgetPt, null);
    assert.equal((await mine(one))[0].betPt, 300);
    assert.equal((await bundle(one)).members.find((m) => m.id === bob).autoBudgetPt, null);
    await proxy.env.DB.prepare("UPDATE yh_races SET start_at_ms=? WHERE id=?").bind(Date.now(), one.raceId).run();
    await assert.rejects(db.setAutoPurchaseBudget(one, "100"), /締切/);
    await assert.rejects(proxy.env.DB.prepare("UPDATE yh_race_members SET auto_budget_pt=100 WHERE race_id=?").bind(one.raceId).run(),
      /PREDICTION_EDIT_CLOSED/);
    assert.equal((await mine(one))[0].betPt, 300);
  } finally {
    await proxy.dispose();
  }
});

test("obtaining the binding on a cold invocation issues no D1 calls", async () => {
  const calls = [];
  const raw = {
    prepare(sql) { calls.push(sql); return {}; },
    batch() { calls.push("batch"); },
  };
  const { getD1 } = load("db", { env: { DB: raw } });
  const db = await getD1();
  assert.deepEqual(calls, []);
  db.prepare("SELECT id FROM groups");
  assert.deepEqual(calls, ["SELECT id FROM yh_groups"]);
});

function defer() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function pauseFirstMarkRead(proxy) {
  const read = defer();
  const resume = defer();
  let paused = false;
  const raw = proxy.env.DB;
  return {
    read: read.promise, resume: resume.resolve,
    proxy: { env: { DB: {
      prepare(sql) {
        const statement = raw.prepare(sql);
        if (!sql.includes("p.marks_json, m.auto_budget_pt") || paused) return statement;
        paused = true;
        return {
          bind(...params) {
            const bound = statement.bind(...params);
            return {
              async first() {
                const data = await bound.first();
                read.resolve();
                await resume.promise;
                return data;
              },
            };
          },
        };
      },
      batch: raw.batch.bind(raw),
    } } },
  };
}

test("concurrent mark saves reject a stale edit and leave the winning marks and tickets intact in both modes", { timeout: 10_000 }, async () => {
  const proxy = await getPlatformProxy({ configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), persist: false, envFiles: [] });
  try {
    const db = load("db", proxy);
    await applyInitialSchema(proxy.env.DB);
    const groupId = "mark-conflict";
    await proxy.env.DB.prepare("INSERT INTO yh_groups(id, created_at) VALUES (?,?)").bind(groupId, Date.now()).run();
    const memberId = await db.addGroupMember(groupId, "アリス");
    const start = {
      groupId, raceDate: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
      startAt: "15:00", title: "予想競合", venue: "中京", raceNumber: "11R", distance: "1800m",
      memberIds: [memberId], newNames: [], grantPt: 500,
      horses: [1, 2, 3].map(num => ({ waku: num, num, name: `テスト${num}`, jockey: "" })),
    };
    for (const autoRules of [{ win: 100 }, null]) {
      const raceId = await db.createRace({ ...start, autoRules });
      const target = { groupId, raceId, memberId };
      await db.updatePredictionMark(target, 3, "▲");
      if (!autoRules) await db.addManualTickets(target, "win", ["3"], 100);

      const stalled = pauseFirstMarkRead(proxy);
      const request = load("db", stalled.proxy).updatePredictionMark(target, 1, "○");
      const rejected = assert.rejects(request, /別の操作で更新/);
      await stalled.read;
      try {
        await db.updatePredictionMark(target, 2, "◎");
        await db.savePredictionComment(target, "競合しないコメント");
      } finally {
        stalled.resume();
      }
      await rejected;
      const result = await db.getRace(groupId, raceId);
      assert.deepEqual(result.picks[0].marks, { 2: "◎", 3: "▲" });
      assert.equal(result.picks[0].comment, "競合しないコメント");
      assert.deepEqual(result.tickets.map(t => t.combo), [autoRules ? "2" : "3"]);

      await db.updatePredictionMark(target, 1, "○");
      assert.deepEqual((await db.getRace(groupId, raceId)).picks[0].marks, { 1: "○", 2: "◎", 3: "▲" });
    }
    // A comment can create the row after the marks read without causing a
    // false marks conflict or having the comment overwritten by the upsert.
    const emptyRace = await db.createRace({ ...start, autoRules: { win: 100 } });
    const target = { groupId, raceId: emptyRace, memberId };
    const stalled = pauseFirstMarkRead(proxy);
    const request = load("db", stalled.proxy).updatePredictionMark(target, 1, "◎");
    await stalled.read;
    try {
      await db.savePredictionComment(target, "初回コメント");
    } finally {
      stalled.resume();
    }
    await request;
    const result = await db.getRace(groupId, emptyRace);
    assert.deepEqual(result.picks[0].marks, { 1: "◎" });
    assert.equal(result.picks[0].comment, "初回コメント");
    assert.deepEqual(result.tickets.map(t => t.combo), ["1"]);
  } finally {
    await proxy.dispose();
  }
});

test("the display and save cap use the same grant default for another legacy race", async () => {
  const proxy = await getPlatformProxy({ configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), persist: false, envFiles: [] });
  try {
    const raw = proxy.env.DB;
    const db = load("db", proxy);
    await applyInitialSchema(raw);
    const groupId = "legacy-grant";
    await raw.prepare("INSERT INTO yh_groups(id,created_at) VALUES (?,0)").bind(groupId).run();
    const memberId = await db.addGroupMember(groupId, "アリス");
    await raw.prepare("UPDATE yh_group_members SET balance_pt=1000 WHERE id=?").bind(memberId).run();
    const sample = {
      groupId, raceDate: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
      startAt: "15:00", title: "移行前レース", venue: "中京", raceNumber: "11R", distance: "1800m",
      memberIds: [memberId], newNames: [], grantPt: 500,
      horses: [{ waku: 1, num: 1, name: "テスト", jockey: "" }], autoRules: { win: 100 },
    };
    const old = await db.createRace({ ...sample, grantPt: 5000, autoRules: null });
    const raceId = await db.createRace(sample);
    await raw.prepare("UPDATE yh_races SET max_bet_pt=NULL WHERE id=?").bind(old).run();
    await db.addManualTickets({ groupId, raceId: old, memberId }, "win", ["1"], 5200);
    const target = { groupId, raceId, memberId };
    const member = (await db.getRace(groupId, raceId)).members[0];
    assert.equal(member.purchaseLimitPt, 1300);
    await db.updatePredictionMark(target, 1, "◎");
    await assert.rejects(db.setAutoPurchaseBudget(target, "1400"), /上限（1300PT）/);
    await db.setAutoPurchaseBudget(target, String(member.purchaseLimitPt));
    const saved = await db.getRace(groupId, raceId);
    assert.equal(saved.tickets[0].betPt, 1300);
    assert.equal(saved.members[0].remainingPt, 0);
  } finally {
    await proxy.dispose();
  }
});

test("manual box, nagashi and formation register batches without partial writes or budget overruns", async () => {
  const proxy = await getPlatformProxy({ configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), persist: false, envFiles: [] });
  try {
    const db = load("db", proxy);
    const { emptySelection, expand } = load("tickets", proxy);
    await applyInitialSchema(proxy.env.DB);
    const groupId = "manual-batches";
    await proxy.env.DB.prepare("INSERT INTO yh_groups(id,created_at) VALUES (?,0)").bind(groupId).run();
    const memberId = await db.addGroupMember(groupId, "テスト");
    const raceId = await db.createRace({
      groupId, raceDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      startAt: "15:00", title: "架空レース", venue: "中京", raceNumber: "11R", distance: "1800m",
      memberIds: [memberId], newNames: [], grantPt: 700, autoRules: null,
      horses: [1, 2, 3, 4].map(num => ({ num, waku: num, name: String(num), jockey: "" })),
    });
    const target = { groupId, raceId, memberId };
    const box = expand("quinella", "box", { ...emptySelection("quinella"), pool: [1, 2, 3] });
    assert.deepEqual(box, ["1-2", "1-3", "2-3"]);
    await db.addManualTickets(target, "quinella", box, 100);
    let view = await db.getRace(groupId, raceId);
    assert.deepEqual(view.tickets.map(t => t.combo), box);
    assert.equal(new Set(view.tickets.map(t => t.batchId)).size, 1);
    await assert.rejects(db.addManualTickets(target, "quinella", ["1-4", "1-2"], 100), /重複した買い目/);
    await assert.rejects(db.addManualTickets(target, "win", ["1", "4"], 300), /残りPT/);
    assert.deepEqual((await db.getRace(groupId, raceId)).tickets.map(t => t.combo), box);
    const nagashi = expand("wide", "nagashi", { ...emptySelection("wide"), axis: [1], partners: [2, 3] });
    const formation = expand("trifecta", "formation", { ...emptySelection("trifecta"), cols: [[1], [2], [3, 4]] });
    const overlap = await Promise.allSettled([
      db.addManualTickets(target, "wide", nagashi, 200),
      db.addManualTickets(target, "trifecta", formation, 200),
    ]);
    assert.equal(overlap.filter(result => result.status === "fulfilled").length, 1);
    view = await db.getRace(groupId, raceId);
    assert.equal(view.members[0].remainingPt, 0);
    assert.equal(view.tickets.length, 5);
    const saved = view.tickets.map(t => t.id);
    await proxy.env.DB.prepare("UPDATE yh_races SET start_at_ms=? WHERE id=?").bind(Date.now(), raceId).run();
    await assert.rejects(db.addManualTickets(target, "win", ["4"], 100), /締切/);
    assert.deepEqual((await db.getRace(groupId, raceId)).tickets.map(t => t.id), saved);
  } finally {
    await proxy.dispose();
  }
});
