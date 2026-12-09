import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const wrangler = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin/wrangler.js");
const migrationDir = "d1-migrations";
const initialSql = readFileSync(new URL("../d1-migrations/0001_race_picks_club.sql", import.meta.url), "utf8").replace(/\r\n/g, "\n");

// One-time bridge for databases previously managed by Workers at request time.
// Use the versioned SQL as the source of column definitions.
const additions = {
  yh_groups: ["access_mode"],
  yh_group_members: ["account_id", "role", "default_purchase_mode"],
  yh_race_members: ["auto_budget_pt", "auto_write_token", "purchase_mode"],
};
const core = [
  "yh_groups", "yh_races", "yh_group_members", "yh_race_members",
  "yh_picks", "yh_tickets", "yh_race_scores",
];
const createTable = (table) => initialSql.match(new RegExp(
  `^CREATE TABLE IF NOT EXISTS ${table} \\(\\n[\\s\\S]*?^  \\);`, "m",
))[0];
const columns = (table) => new Map(
  [...createTable(table).matchAll(/^ {4}([a-z_]+) (TEXT|INTEGER)(?: .*)?,?$/gm)]
    .map(([definition, name]) => [name, definition.trim().replace(/,$/, "")]),
);

export function adoptionStatements(existing) {
  if (!core.some((name) => existing.has(name))) return [];
  const sql = [];
  for (const table of core) {
    const present = existing.get(table);
    if (!present) throw new Error(`既存DBの対象テーブルが不足しています: ${table}`);
    for (const [name, definition] of columns(table)) {
      if (present.has(name)) continue;
      if (!(additions[table] ?? []).includes(name)) {
        throw new Error(`旧データの事前確認が必要です（列不足: ${table}.${name}）`);
      }
      sql.push(`ALTER TABLE ${table} ADD COLUMN ${definition};`);
    }
  }
  return sql.length ? [createTable("yh_login_accounts"), ...sql] : [];
}

export const LEGACY_READINESS = `SELECT
  EXISTS (SELECT 1 FROM yh_race_members WHERE group_member_id IS NULL) AS member_links,
  EXISTS (SELECT 1 FROM yh_races WHERE start_at_ms IS NULL AND start_at <> '') AS start_times,
  EXISTS (SELECT 1 FROM yh_races WHERE results_json IS NOT NULL AND settled_at IS NULL) AS settlements,
  EXISTS (SELECT 1 FROM yh_group_members WHERE wallet_seeded = 0) AS wallets`;

function main() {
  const [mode, ...args] = process.argv.slice(2);
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { config: { type: "string" }, "persist-to": { type: "string" }, check: { type: "boolean" } },
  });
  if (!["local", "remote"].includes(mode) || positionals.length > 1 ||
      (mode === "remote" && (!values.config || values["persist-to"] || (!values.check && !positionals[0])))) {
    throw new Error("使用方法: npm run db:migrate:local [-- DB名 --config ファイル --persist-to パス] / npm run db:migrate:remote -- DB名 --config ファイル");
  }
  const config = values.config ?? "wrangler.jsonc";
  const binding = JSON.parse(readFileSync(config, "utf8")).d1_databases?.find((entry) => entry.binding === "DB");
  const name = positionals[0] ?? binding?.database_name;
  if (!name || binding?.database_name !== name || binding.migrations_dir !== migrationDir ||
      (mode === "remote" && (!binding.database_id || binding.database_id === "00000000-0000-0000-0000-000000000000"))) {
    throw new Error(`指定した構成の DB バインディングに、対象D1名と migrations_dir: "${migrationDir}" を設定してください。`);
  }
  const target = [name, `--${mode}`, "--config", config];
  if (values["persist-to"]) target.push("--persist-to", values["persist-to"]);
  function run(command, options) {
    const result = spawnSync(process.execPath, [wrangler, "d1", ...command, ...target, ...options], {
      encoding: "utf8", stdio: ["inherit", "pipe", "inherit"], maxBuffer: 2 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stdout?.trim() || "Wrangler の実行に失敗しました。");
    return result.stdout;
  }
  function query(sql) {
    const output = JSON.parse(run(["execute"], ["--json", "--command", sql]));
    if (output.length !== 1 || output[0].success !== true) throw new Error("D1の事前確認に失敗しました。");
    return output[0].results;
  }

  if (values.check) {
    const ledger = binding.migrations_table ?? "d1_migrations";
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(ledger)) throw new Error("不正なマイグレーション管理テーブル名です。");
    const exists = query(`SELECT name FROM sqlite_schema WHERE type='table' AND name='${ledger}'`).length > 0;
    const applied = new Set(exists ? query(`SELECT name FROM "${ledger}"`).map((row) => row.name) : []);
    const pending = readdirSync(resolve(dirname(config), migrationDir))
      .filter((file) => file.endsWith(".sql") && !applied.has(file));
    if (pending.length > 0) {
      throw new Error(`適用されていないD1マイグレーションがあります (${name}): ${pending.join(", ")}`);
    }
    console.log(`${name}: D1マイグレーションの適用を確認しました。`);
    return;
  }

  const existing = new Map();
  for (const { name: table } of query("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'yh_%'")) {
    if (!core.includes(table)) continue;
    existing.set(table, new Set(query(`PRAGMA table_info(${table})`).map(({ name }) => name)));
  }
  const sql = adoptionStatements(existing);
  if (existing.size > 0) {
    const [pending] = query(LEGACY_READINESS);
    const issues = Object.keys(pending).filter((key) => pending[key] !== 0);
    if (issues.length > 0) {
      throw new Error(`未補完の旧データがあります。データを変更せず停止しました: ${issues.join(", ")}`);
    }
  }

  if (sql.length > 0) {
    const dir = mkdtempSync(join(tmpdir(), "race-picks-d1-"));
    try {
      const path = join(dir, "adopt.sql");
      writeFileSync(path, sql.join("\n"));
      console.log(run(["execute"], ["--file", path]).trim());
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  console.log(run(["migrations", "apply"], []).trim());
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
