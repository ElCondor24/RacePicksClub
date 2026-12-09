import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
const source=readFileSync(new URL("../src/lib/auth-rate-limit.ts",import.meta.url),"utf8");
const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function load(env,headers={}) {
  const module={exports:{}};
  const imports={"@opennextjs/cloudflare":{getCloudflareContext:async()=>({env})},"next/headers":{headers:async()=>new Headers(headers)}};
  new Function("require","module","exports",js)(id=>imports[id],module,module.exports);
  return module.exports.allowAuthAttempt;
}
test("activation and sign-in check both edge limits; required bindings fail closed",async()=>{
  const keys=[];
  const a=load({AUTH_REQUIRE_EDGE_LIMIT:"1",AUTH_VISITOR:{limit:async({key})=>{keys.push(key);return {success:true}}},AUTH_TOTAL:{limit:async({key})=>{keys.push(key);return {success:false}}}},{"cf-connecting-ip":"192.0.2.1","x-forwarded-for":"203.0.113.11"});
  assert.equal(await a("activate"),false);
  assert.deepEqual(keys,["activate:192.0.2.1","activate"]);
  assert.equal(await load({AUTH_REQUIRE_EDGE_LIMIT:"1"})("login"),false);
  assert.equal(await load({})("login"),true);
});
