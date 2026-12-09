import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import { applyInitialSchema } from "./helpers/d1-schema.js";
import { load } from "./helpers/load-db.js";

test("archive ranks payouts per race rather than balances, resolving ties by roster order", async () => {
  const proxy = await getPlatformProxy({
    configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)),
    persist: false, envFiles: [],
  });
  try {
    const d1 = proxy.env.DB;
    await applyInitialSchema(d1);
    await d1.prepare("INSERT INTO yh_groups (id, created_at) VALUES ('group',1),('other',1)").run();
    await d1.prepare(
      "INSERT INTO yh_group_members (id, group_id, name, sort_order, created_at, balance_pt) " +
      "VALUES ('a','group','A',0,1,40000),('b','group','B',1,1,3000)," +
      "('c','group','C',2,1,2000),('x','other','Wrong group',0,1,50000)",
    ).run();
    for (const [id, archived] of [["past",1],["tie",1],["zero",1],["unavailable",1],["open",0]]) {
      await d1.prepare("INSERT INTO yh_races (id, group_id, title, archived, created_at, settled_at, horses_json) VALUES (?, 'group', ?, ?, 1, ?, '[]')")
        .bind(id,id,archived,id === "unavailable" || !archived ? null : 1).run();
    }
    const score = (race, member, gain, total) => d1.prepare(
      "INSERT INTO yh_race_scores (race_id, group_member_id, ticket_count, hit_count, bet_pt, gain_pt, total_pt, settled_at) " +
      "VALUES (?,?,1,?,100,?,?,1)",
    ).bind(race,member,gain > 0 ? 1 : 0,gain,total);
    await d1.batch([
      score("past","a",100,40000), score("past","b",1200,3000), score("past","x",1500,50000),
      score("tie","c",2000,9000), score("tie","a",2000,3000), score("zero","a",0,40000), score("open","a",500,600),
    ]);
    const group = await load("db", proxy).getGroup("group");
    const summaries = Object.fromEntries(group.races.map((race) => [race.id,[race.topPayoutName,race.topPayoutPt]]));
    assert.deepEqual(summaries, { past:["B",1200], tie:["A",2000], zero:["A",0], unavailable:[null,null], open:[null,null] });
    assert.equal(group.totals[0].member.name,"A");
    assert.equal(group.totals[0].balancePt,40000);
  } finally {
    await proxy.dispose();
  }
});
