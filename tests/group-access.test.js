import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import ts from "typescript";
import * as credentials from "../src/lib/password-credentials.mjs";
import { initialSql } from "./helpers/d1-schema.js";

const groupAccess = readFileSync(new URL("../src/lib/group-access.ts", import.meta.url), "utf8");
const migrations = ["0002_auth_revocation.sql", "0004_password_login.sql", "0005_password_invitations.sql", "0006_password_resets.sql", "0007_group_authorization.sql"].map(
  (name) => readFileSync(new URL(`../d1-migrations/${name}`, import.meta.url), "utf8"),
);
const rewrite = (sql) => sql.replace(/\b(groups|races|race_members|picks|group_members|tickets|race_scores)\b/g, "yh_$1");

function createHarness() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(initialSql);
  sqlite.exec(`
    INSERT INTO yh_groups (id, created_at) VALUES ('legacy', 0);
    INSERT INTO yh_groups (id, created_at, access_mode) VALUES ('locked', 0, 'login_required'), ('other', 0, 'login_required');
    INSERT INTO yh_login_accounts (id, email, display_name) VALUES ('a','me@example.test','Me'), ('b','other@example.test','Other');
    INSERT INTO yh_group_members (id, group_id, name, sort_order, created_at, account_id, role)
    VALUES ('me', 'locked', 'Me', 0, 0, 'a', 'member'), ('other-admin', 'other', 'Other', 0, 0, 'b', 'admin');
  `);
  for (const sql of migrations) sqlite.exec(sql);

  function issue() {
    const { password, salt, verifier } = credentials.issuePassword();
    sqlite.prepare(`INSERT INTO yh_password_credentials(account_id, login_id, salt, verifier)
      VALUES ('a', 'sample-user', ?, ?) ON CONFLICT(account_id) DO UPDATE SET
      salt = excluded.salt, verifier = excluded.verifier, failed_count = 0, failure_window_ms = 0`).run(salt, verifier);
    return password;
  }

  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(rewrite(sql));
      const prepared = (params) => ({
        bind: (...args) => prepared(args),
        first: async () => statement.get(...params) ?? null,
        run: () => ({ meta: { changes: Number(statement.run(...params).changes) } }),
      });
      return prepared([]);
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map(s => s.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    },
  };
  const jar = new Map();
  const imports = {
    "./db": { getD1: async () => db },
    "./password-credentials.mjs": credentials,
    "next/headers": { cookies: async () => ({ get: (name) => jar.get(name), set: (name, value, options) => jar.set(name, { value, options }) }) },
    "next/navigation": { redirect: (path) => { throw Error("REDIRECT " + path); }, notFound: () => { throw Error("NOT_FOUND"); } },
  };
  const js = ts.transpileModule(groupAccess, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)((name) => imports[name], module, module.exports);
  return { sqlite, jar, issue, db, auth: module.exports };
}

test("operator-issued login retains group membership and browser sessions", async () => {
  const { sqlite, jar, issue, auth } = createHarness();
  try {
    assert.equal((await auth.requireGroupAction("legacy", { admin: true })).isAdmin, true);
    await assert.rejects(auth.requireGroupPage("locked"), /REDIRECT \/login\?group=locked/);
    const password = issue();
    assert.equal(await auth.passwordLogin("SAMPLE-user", password, true), true);
    assert.equal(jar.get("rpc_session").options.maxAge, 30 * 86400);
    assert.equal(jar.get("rpc_session").options.httpOnly, true);
    assert.deepEqual(await auth.requireGroupPage("locked"), { mode: "login_required", memberId: "me", accountId: "a", isAdmin: false });
    assert.equal((await auth.requireGroupAction("locked", { memberId: "me" })).memberId, "me");
    await assert.rejects(auth.requireGroupAction("locked", { memberId: "other-admin" }), /権限/);
    await assert.rejects(auth.requireGroupAction("locked", { legacyOnly: true }), /権限/);
    await assert.rejects(auth.requireGroupAction("locked", { admin: true }), /権限/);
    await assert.rejects(auth.requireGroupPage("other"), /NOT_FOUND/);
    sqlite.exec("UPDATE yh_group_members SET active = 0 WHERE id = 'me'");
    await assert.rejects(auth.requireGroupAction("locked"), /権限/);
    assert.equal(auth.loginDestination("//outside.test"), "/");
    await auth.endLogin();
    assert.equal(await auth.getLoginAccount(), null);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM yh_login_sessions").get().n, 0);
  } finally { sqlite.close(); }
});

test("wrong, unknown and throttled credentials do not create a session", async () => {
  const { sqlite, jar, issue, auth } = createHarness();
  try {
    const password = issue();
    const wrong = credentials.issuePassword().password;
    assert.equal(await auth.passwordLogin("unknown-id", password, false), false);
    assert.equal(await auth.passwordLogin("sample-user", "", false), false);
    for (let i = 0; i < 10; i++) assert.equal(await auth.passwordLogin("sample-user", wrong, false), false);
    assert.equal(await auth.passwordLogin("sample-user", password, false), false);
    assert.equal(jar.get("rpc_session"), undefined);
    sqlite.exec("UPDATE yh_password_credentials SET failure_window_ms = 0");
    assert.equal(await auth.passwordLogin("sample-user", password, false), true);
    assert.equal(jar.get("rpc_session").options.maxAge, undefined);
    assert.equal(sqlite.prepare("SELECT failed_count FROM yh_password_credentials").get().failed_count, 0);
  } finally { sqlite.close(); }
});

test("rotation, deactivation and expiration revoke sessions without changing member IDs", async () => {
  const { sqlite, jar, issue, auth } = createHarness();
  try {
    const first = issue();
    assert.equal(await auth.passwordLogin("sample-user", first, true), true);
    const old = jar.get("rpc_session");
    const second = issue();
    assert.equal(await auth.getLoginAccount(), null);
    assert.equal(await auth.passwordLogin("sample-user", first, true), false);
    assert.equal(await auth.passwordLogin("sample-user", second, true), true);
    sqlite.exec("UPDATE yh_login_accounts SET active=0 WHERE id='a'");
    assert.equal(await auth.passwordLogin("sample-user", second, true), false);
    sqlite.exec("UPDATE yh_login_accounts SET active=1 WHERE id='a'");
    assert.equal(await auth.getLoginAccount(), null);
    jar.set("rpc_session", old);
    assert.equal(await auth.getLoginAccount(), null);
    assert.equal(await auth.passwordLogin("sample-user", second, false), true);
    sqlite.exec("UPDATE yh_login_sessions SET expires_at=0");
    assert.equal(await auth.getLoginAccount(), null);
    assert.equal(sqlite.prepare("SELECT account_id FROM yh_group_members WHERE id='me'").get().account_id, "a");
  } finally { sqlite.close(); }
});

test("member invitations require an active group admin; replacement, expiration and one-use are enforced", async () => {
  const { sqlite, auth, db } = createHarness();
  try {
    const invitations = readFileSync(new URL("../src/lib/password-invitations.ts", import.meta.url), "utf8");
    const js = ts.transpileModule(invitations,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
    const module = {exports:{}};
    const deps = {"./db":{getD1:async()=>db},"./password-credentials.mjs":credentials};
    new Function("require","module","exports",js)(id=>deps[id],module,module.exports);
    const {issueInvitation,redeemInvitation} = module.exports;
    sqlite.exec(`
      INSERT INTO yh_group_members (id,group_id,name,sort_order,created_at) VALUES
        ('slot','locked','Invitee',1,0),('slot2','locked','Second',2,0),('legacy-slot','legacy','Legacy',0,0);
      UPDATE yh_group_members SET role='admin' WHERE id='me';
    `);
    const admin = credentials.issuePassword();
    sqlite.prepare("INSERT INTO yh_password_credentials(account_id,login_id,salt,verifier) VALUES ('a','operator',?,?)").run(admin.salt,admin.verifier);
    assert.equal(await issueInvitation("legacy","legacy-slot","me","legacy-slot"),null);
    assert.equal(await issueInvitation("locked","slot","other-admin","new-id"),null);
    assert.equal(await issueInvitation("locked","slot","me","operator"),null);
    let token=await issueInvitation("locked","slot","me","new-id");
    assert.match(token,/^[0-9a-f]{64}$/);
    assert.notEqual(sqlite.prepare("SELECT token_hash FROM yh_password_invitations WHERE member_id='slot'").get().token_hash,token);
    assert.equal(await issueInvitation("locked","slot2","me","new-id"),null);
    const password="Fixture passphrase 772, not a credential";
    assert.equal(await redeemInvitation(token,"short"),null);
    sqlite.exec("UPDATE yh_password_invitations SET expires_at=0");
    assert.equal(await redeemInvitation(token,password),null);
    token=await issueInvitation("locked","slot","me","new-id");
    const latest=await issueInvitation("locked","slot","me","new-id");
    assert.notEqual(token,latest);
    assert.equal(await redeemInvitation(token,password),null);
    sqlite.exec("UPDATE yh_group_members SET role='member' WHERE id='me'");
    assert.equal(await redeemInvitation(latest,password),null);
    sqlite.exec("UPDATE yh_group_members SET role='admin' WHERE id='me'");
    const result=await Promise.all([redeemInvitation(latest,password),redeemInvitation(latest,password)]);
    assert.equal(result.filter(x=>x==="locked").length,1);
    assert.equal(await redeemInvitation(latest,password),null);
    assert.equal(await issueInvitation("locked","slot","me","different"),null);
    assert.equal(sqlite.prepare("SELECT scheme FROM yh_password_credentials WHERE login_id='new-id'").get().scheme,"scrypt_v1");
    assert.equal(await auth.passwordLogin("new-id",password,false),true);
    assert.equal((await auth.requireGroupPage("locked")).memberId,"slot");
    assert.equal((await auth.requireGroupPage("locked")).isAdmin,false);
    await assert.rejects(auth.requireGroupPage("other"),/NOT_FOUND/);
    assert.equal(await auth.passwordLogin("operator",admin.password,false),true);
  } finally { sqlite.close(); }
});

test("password reset is one-use, revokes all sessions, and retains ID and membership",async()=>{
  const {sqlite,auth,db,issue,jar}=createHarness();
  const old=issue();
  try{
    assert.equal(await auth.passwordLogin("sample-user",old,false),true);
    const first=jar.get("rpc_session");
    jar.clear();
    assert.equal(await auth.passwordLogin("sample-user",old,true),true);
    const second=jar.get("rpc_session");
    const source=readFileSync(new URL("../src/lib/password-resets.ts",import.meta.url),"utf8");
    const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
    const mod={exports:{}};
    const native=await import("node:crypto");
    new Function("require","module","exports",js)(id=>({"node:crypto":native,"./db":{getD1:async()=>db},"./password-credentials.mjs":credentials})[id],mod,mod.exports);
    const {resetPassword}=mod.exports;
    const token=native.randomBytes(32).toString("hex");
    const hash=native.createHash("sha256").update("rpc:reset:v1:").update(token).digest("hex");
    const password="A fictional passphrase for testing";
    const put=(until)=>sqlite.prepare("INSERT INTO yh_password_resets (account_id,token_hash,expires_at) VALUES ('a',?,?) ON CONFLICT(account_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at").run(hash,until);
    put(Date.now()-1);
    assert.equal(await resetPassword(token,password),false);
    put(Date.now()+60000);
    sqlite.exec("UPDATE yh_login_accounts SET active=0 WHERE id='a'; UPDATE yh_login_accounts SET active=1 WHERE id='a'");
    assert.equal(await resetPassword(token,password),false);
    put(Date.now()+60000);
    const result=await Promise.all([resetPassword(token,password),resetPassword(token,password)]);
    assert.equal(result.filter(Boolean).length,1);
    assert.equal(await resetPassword(token,password),false);
    for(const session of [first,second]){jar.set("rpc_session",session);assert.equal(await auth.getLoginAccount(),null);}
    assert.equal(await auth.passwordLogin("sample-user",old,false),false);
    assert.equal(await auth.passwordLogin("sample-user",password,false),true);
    assert.equal((await auth.requireGroupPage("locked")).memberId,"me");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM yh_password_resets").get().n,0);
  } finally {sqlite.close();}
});
