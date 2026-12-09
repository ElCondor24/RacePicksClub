import { readFileSync } from "node:fs";

export const initialSql = readFileSync(new URL("../../d1-migrations/0001_race_picks_club.sql", import.meta.url), "utf8");

export async function applyInitialSchema(db) {
  // The migration separates statements with blank lines (trigger bodies contain semicolons).
  const statements = initialSql.trim().split(/;\n\n/);
  await db.batch(statements.map((sql) => db.prepare(sql)));
}
