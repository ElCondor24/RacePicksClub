import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const nativeRequire = createRequire(import.meta.url);
const modules = new Map();
function load(name) {
  if (modules.has(name)) return modules.get(name);
  const source = readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(
    (id) => id.startsWith("./") ? load(id.slice(2)) : nativeRequire(id), module, module.exports,
  );
  modules.set(name, module.exports);
  return module.exports;
}

const { parseRaceImportCsv, formatRaceImportCsv, RACE_CSV_TEMPLATE } = load("race-import-csv");

test("round trips all race details and horses from an Excel-friendly CSV", () => {
  const sample = parseRaceImportCsv(RACE_CSV_TEMPLATE);
  const race = { ...sample, title: 'テスト, "G1"', horses: sample.horses.map((h) => ({ ...h, jockey: "A, B" })) };
  assert.deepEqual(parseRaceImportCsv("\uFEFF" + formatRaceImportCsv(race)), race);
});

test("rejects invalid calendar dates, invalid horse rows, and duplicate numbers", () => {
  assert.throws(() => parseRaceImportCsv(RACE_CSV_TEMPLATE.replace("2027-01-10", "2027-02-30")), /発走日/);
  assert.throws(() => parseRaceImportCsv(RACE_CSV_TEMPLATE.replace("2,2,", "2,1,")), /重複/);
  assert.throws(() => parseRaceImportCsv(RACE_CSV_TEMPLATE.replace("2,2,", "9,2,")), /枠番/);
  assert.throws(() => parseRaceImportCsv(RACE_CSV_TEMPLATE + '\n"未完'), /引用符/);
});

test("bundled fictional race and result CSVs work together", () => {
  const { parseResultCsv } = load("parse-result-csv");
  const example = (name) => readFileSync(new URL(`../examples/${name}.csv`, import.meta.url), "utf8");
  const race = parseRaceImportCsv(example("race"));
  const result = parseResultCsv(example("result"), race.horses.map(horse => horse.num));
  assert.match(race.title, /架空/);
  assert.deepEqual(result.results, { first: 1, second: 2, third: 3 });
  assert.equal(result.gains.gains.win["1"], 360);
});
