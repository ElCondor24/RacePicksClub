import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { issuePassword, normalizeLoginId } from "../src/lib/password-credentials.mjs";

const wrangler = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin/wrangler.js");
const q = (value) => "'" + value.replaceAll("'", "''") + "'";

function main() {
  const { values: v } = parseArgs({ options: {
    local: { type: "boolean" }, remote: { type: "boolean" },
    config: { type: "string" }, database: { type: "string" }, "persist-to": { type: "string" },
    "reset-link": {type:"boolean"}, origin: {type:"string"},
    "login-id": { type: "string" }, "account-id": { type: "string" }, "display-name": { type: "string" },
  } });
  if (Boolean(v.local) === Boolean(v.remote) || (v.remote && (!v.config || !v.database || v["persist-to"]))) {
    throw new Error("--local または --remote を指定してください。遠隔では --database と --config が必須です。");
  }
  const loginId = normalizeLoginId(v["login-id"] ?? "");
  if (!loginId) throw new Error("--login-id は半角英数字・_・- の3〜48文字で指定してください。");
  const existing = v["account-id"];
  const display = v["display-name"]?.trim() ?? "";
  if (existing !== undefined ? !/^[A-Za-z0-9_-]{1,64}$/.test(existing) || v["display-name"] !== undefined
    : display.length === 0 || display.length > 40 || /[\u0000-\u001f\u007f]/.test(display)) {
    throw new Error("新規発行では --display-name、再発行では --account-id を指定してください。");
  }
  const config = v.config ?? "wrangler.jsonc";
  const binding = JSON.parse(readFileSync(config, "utf8")).d1_databases?.find((b) => b.binding === "DB");
  const db = v.database ?? binding?.database_name;
  if (!db || binding?.database_name !== db || (v.remote &&
      (!binding.database_id || binding.database_id === "00000000-0000-0000-0000-000000000000"))) {
    throw new Error("Wrangler設定の DB バインディングと対象のD1名・IDを確認してください。");
  }

  const common = [wrangler, "d1", "execute", db, v.remote ? "--remote" : "--local", "--config", config];
  if (v["persist-to"]) common.push("--persist-to", v["persist-to"]);
  function run(mode, input) {
    const result = spawnSync(process.execPath, [...common, ...(mode === "--file" ? [] : ["--json"]), mode, input], {
      encoding: "utf8", maxBuffer: 2 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
    });
    if (result.status !== 0) throw new Error("D1の操作に失敗しました。移行の適用、権限、IDの重複を確認してください。");
    // Remote file imports emit progress lines, even with --json. The read-back below verifies success.
    if (mode === "--file") return;
    const output = JSON.parse(result.stdout);
    if (!Array.isArray(output) || !output.length || output.some((item) => item.success !== true)) {
      throw new Error("D1の操作結果を確認できませんでした。");
    }
    return output;
  }

  if(v["reset-link"]){
    if(!existing||!v.origin) throw new Error("再設定には --account-id、--login-id、--origin が必要です。");
    const origin=new URL(v.origin);
    if((origin.protocol!=="https:" && !(v.local&&origin.protocol==="http:"&&["127.0.0.1","localhost"].includes(origin.hostname)))
      ||origin.pathname!=="/"||origin.search||origin.hash||origin.username||origin.password) throw new Error("対象アプリのオリジンだけを指定してください。");
    const token=randomBytes(32).toString("hex");
    const digest=createHash("sha256").update("rpc:reset:v1:").update(token).digest("hex");
    const now=Date.now();
    const result=run("--command", `DELETE FROM yh_password_resets WHERE expires_at<=${now};
      INSERT INTO yh_password_resets(account_id,token_hash,expires_at)
      SELECT a.id,${q(digest)},${now+30*60*1000} FROM yh_login_accounts a JOIN yh_password_credentials p ON p.account_id=a.id
      WHERE a.id=${q(existing)} AND p.login_id=${q(loginId)} AND a.active=1
      ON CONFLICT(account_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,
        group_id=NULL,target_member_id=NULL,issuer_member_id=NULL,issuer_account_id=NULL
      RETURNING account_id;`);
    if(result.at(-1).results?.[0]?.account_id!==existing) throw new Error("一致する有効なアカウントがありません。");
    console.log(`対象D1: ${db}\n再設定リンク（30分・1回限り）: ${origin.origin}/reset-password#${token}`);
    return;
  }
  const accountId = existing ?? randomUUID();
  const { password, salt, verifier } = issuePassword();
  const create = existing ? "" :
    `INSERT INTO yh_login_accounts(id,email,display_name) VALUES (${q(accountId)}, ${q("password-only:" + accountId)}, ${q(display)});\n`;
  const sql = `${create}
INSERT INTO yh_password_credentials(account_id,login_id,salt,verifier)
SELECT id, ${q(loginId)}, ${q(salt)}, ${q(verifier)} FROM yh_login_accounts WHERE id = ${q(accountId)} AND active=1
ON CONFLICT(account_id) DO UPDATE SET login_id=excluded.login_id, salt=excluded.salt,
  verifier=excluded.verifier, scheme='generated_v1', failed_count=0, failure_window_ms=0;`;
  const dir = mkdtempSync(join(tmpdir(), "race-picks-issue-"));
  try {
    const path = join(dir, "issue.sql");
    // Only the salt and verification hash go to D1. The password is not in the file or command arguments.
    writeFileSync(path, sql, { mode: 0o600 });
    run("--file", path);
    const [confirmed] = run("--command", `SELECT account_id FROM yh_password_credentials
      WHERE account_id=${q(accountId)} AND login_id=${q(loginId)} AND verifier=${q(verifier)}`);
    if (confirmed.results?.[0]?.account_id !== accountId) {
      throw new Error("対象の有効なアカウントがないか、発行直後に変更されています。");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`対象D1: ${db}\nアカウントID: ${accountId}\nログインID: ${loginId}\nパスワード（今回のみ表示）: ${password}`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
