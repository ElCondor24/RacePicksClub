import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import * as credentials from "../src/lib/password-credentials.mjs";
import { applyInitialSchema } from "./helpers/d1-schema.js";
import { load } from "./helpers/load-db.js";

test("server actions enforce group permissions, scoped reset, and all prediction cutoff paths", async () => {
  const proxy = await getPlatformProxy({ configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), persist: false, envFiles: [] });
  try {
    const raw = proxy.env.DB;
    await applyInitialSchema(raw);
    for (const migration of ["0002_auth_revocation", "0004_password_login", "0005_password_invitations", "0006_password_resets", "0007_group_authorization"]) {
      const sql = readFileSync(new URL("../d1-migrations/" + migration + ".sql", import.meta.url), "utf8");
      await raw.batch(sql.trim().split(/;\n\n/).map(statement => raw.prepare(statement)));
    }
    const jar = new Map(), cache = new Map();
    const imports = {
      "./password-credentials.mjs": credentials,
      "next/cache": { revalidatePath() {} },
      "next/headers": { cookies: async () => ({ get: key => jar.get(key), set: (key, value) => jar.set(key, {value}) }) },
      "next/navigation": { redirect(path) { throw Object.assign(new Error("REDIRECT " + path), {digest:"NEXT_REDIRECT"}); } },
    };
    const api = name => load(name, proxy, cache, imports);
    const auth = api("group-access"), actions = api("actions"), purchases = api("purchase-actions");
    const resets = api("password-resets"), recovery = api("invitation-actions"), db = api("db");
    const form = (name, value) => { const data = new FormData(); data.set(name,value); return data; };
    const execute = (sql, ...params) => (params.length ? raw.prepare(sql).bind(...params) : raw.prepare(sql)).run();
    const scalar = (sql, key) => raw.prepare(sql).first(key);
    await execute("INSERT INTO yh_groups (id,created_at,access_mode) VALUES ('mine',0,'login_required'),('other',0,'login_required'),('existing',0,'legacy_link')");
    const accounts = {};
    for (const [account, group, role] of [["alice","mine","member"],["bob","mine","member"],["carol","mine","admin"],["dave","other","admin"]]) {
      const issued = credentials.issuePassword();
      accounts[account] = issued.password;
      await execute("INSERT INTO yh_login_accounts (id,email,display_name) VALUES (?,?,?)", account,account+"@example.test",account);
      await execute("INSERT INTO yh_password_credentials (account_id,login_id,salt,verifier) VALUES (?,?,?,?)",account,account,issued.salt,issued.verifier);
      await execute("INSERT INTO yh_group_members (id,group_id,name,sort_order,created_at,account_id,role) VALUES (?,?,?,0,0,?,?)",account,group,account,account,role);
    }
    const login = async (id, password=accounts[id]) => { jar.clear(); assert.equal(await auth.passwordLogin(id,password,false),true); };
    const groupId="mine", memberId="alice";
    const raceDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0,10);
    const input = {groupId,raceDate,startAt:"15:00",title:"Fixture",venue:"中京",raceNumber:"11R",distance:"1800m",memberIds:["alice","bob"],newNames:[],grantPt:300,
      horses:[{waku:1,num:1,name:"Test A",jockey:""},{waku:2,num:2,name:"Test B",jockey:""}]};
    const manual = await db.createRace({...input,autoRules:null});
    const auto = await db.createRace({...input,autoRules:{win:100}});
    const outside = await db.createRace({...input,groupId:"other",memberIds:["dave"],autoRules:null});
    const groupCount = await scalar("SELECT COUNT(*) AS n FROM yh_groups","n");

    await assert.rejects(actions.createGroupAction(undefined,form("accessMode","login_required")), /REDIRECT \/login/);
    assert.match((await purchases.addManualTicketsAction(groupId,manual,"win",["1"],100)).error,/権限/);
    await login("alice");
    assert.deepEqual((await auth.listMemberGroups("alice")).map(g=>g.id),["mine"]);
    assert.match((await actions.createGroupAction(undefined,form("accessMode","login_required"))).error,/権限/);
    assert.match((await actions.createGroupAction(undefined,form("accessMode","legacy_link"))).error,/権限/);
    assert.equal(await scalar("SELECT COUNT(*) AS n FROM yh_groups","n"),groupCount);
    assert.ok((await actions.setMarkAction(groupId,manual,"bob",1,"◎")).error);
    assert.match((await purchases.addManualTicketsAction("other",outside,"win",["1"],100)).error,/権限/);
    assert.ok((await purchases.addManualTicketsAction(groupId,outside,"win",["1"],100)).error);
    assert.equal((await recovery.issueMemberResetAction(groupId,"bob")).token,undefined);

    // Same action entry points must succeed before the cutoff, with identical fixture payload shape.
    assert.deepEqual(await actions.setMarkAction(groupId,manual,memberId,1,"◎"),{});
    assert.deepEqual(await actions.saveCommentAction(groupId,manual,memberId,"before"),{});
    assert.equal((await purchases.addManualTicketsAction(groupId,manual,"win",["1"],100)).saved,true);
    await assert.rejects(purchases.saveAutoBudgetAction(groupId,auto,{},form("autoBudgetPt","200")),/REDIRECT/);
    assert.deepEqual(await actions.setMarkAction(groupId,auto,memberId,1,"◎"),{});
    const ticket = (await db.getRace(groupId,manual)).tickets[0].id;
    assert.equal((await purchases.removeManualTicketAction(groupId,manual,{},form("ticketId",ticket))).saved,true);
    assert.equal((await purchases.addManualTicketsAction(groupId,manual,"win",["1"],100)).saved,true);
    const current = (await db.getRace(groupId,manual)).tickets[0].id;

    await execute("UPDATE yh_races SET start_at_ms=? WHERE id IN (?,?)", Date.now(),manual,auto);
    const snapshot = async () => Promise.all([db.getRace(groupId,manual),db.getRace(groupId,auto)]);
    const saved = await snapshot();
    for (const denied of [
      await actions.setMarkAction(groupId,manual,memberId,2,"○"),
      await actions.setMarkAction(groupId,auto,memberId,2,"◎"),
      await actions.saveCommentAction(groupId,manual,memberId,"after"),
      await purchases.addManualTicketsAction(groupId,manual,"win",["2"],100),
      await purchases.removeManualTicketAction(groupId,manual,{},form("ticketId",current)),
      await purchases.saveAutoBudgetAction(groupId,auto,{},form("autoBudgetPt","100")),
      await purchases.switchToManualPurchaseAction(groupId,auto,{}),
    ]) { assert.match(denied.error,/締切/); assert.notEqual(denied.saved,true); }
    assert.deepEqual(await snapshot(),saved);
    assert.equal((await db.getRace("other",outside)).tickets.length,0);

    await login("carol");
    assert.match((await actions.createGroupAction(undefined,form("accessMode","login_required"))).error,/権限/);
    assert.equal((await recovery.issueMemberResetAction(groupId,"carol")).token,undefined);
    assert.equal((await recovery.issueMemberResetAction(groupId,"dave")).token,undefined);
    assert.equal((await recovery.issueMemberResetAction("other","dave")).token,undefined);
    const first = (await recovery.issueMemberResetAction(groupId,"alice")).token;
    const second = (await recovery.issueMemberResetAction(groupId,"alice")).token;
    assert.match(second,/^[a-f0-9]{64}$/); assert.notEqual(first,second);
    const nextPassword = "A fictional new member passphrase";
    assert.equal(await resets.resetPassword(first,nextPassword),false);
    await execute("INSERT INTO yh_group_members (id,group_id,name,sort_order,created_at,account_id,role) VALUES ('alice2','other','Alice',0,0,'alice','member')");
    assert.equal((await recovery.issueMemberResetAction(groupId,"alice")).token,undefined);
    assert.equal(await resets.resetPassword(second,nextPassword),false);
    await execute("DELETE FROM yh_group_members WHERE id='alice2'");
    await execute("UPDATE yh_group_members SET role='member' WHERE id='carol'");
    assert.equal(await resets.resetPassword(second,nextPassword),false);
    await execute("UPDATE yh_group_members SET role='admin' WHERE id='carol'");
    await execute("UPDATE yh_login_accounts SET can_create_groups=1 WHERE id='alice'");
    assert.equal((await recovery.issueMemberResetAction(groupId,"alice")).token,undefined);
    assert.equal(await resets.resetPassword(second,nextPassword),false);
    await execute("UPDATE yh_login_accounts SET can_create_groups=0 WHERE id='alice'");
    const final = (await recovery.issueMemberResetAction(groupId,"alice")).token;
    assert.equal(await resets.resetPassword(final,nextPassword),true);
    assert.equal(await resets.resetPassword(final,nextPassword),false);
    assert.equal(await auth.passwordLogin("alice",accounts.alice,false),false);
    await login("alice",nextPassword);
    assert.equal((await auth.requireGroupAction(groupId)).memberId,"alice");
    assert.equal((await auth.requireGroupAction("existing")).mode,"legacy_link");
  } finally { await proxy.dispose(); }
});
