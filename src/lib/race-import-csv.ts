import { normalizeTime, toStartAtMs } from "./deadline";
import type { Horse } from "./types";

export const MAX_RACE_CSV = 64 * 1024;
export type RaceImport = {
  title: string;
  venue: string;
  raceNumber: string;
  distance: string;
  raceDate: string;
  startAt: string;
  horses: Horse[];
};

const META_HEADERS = ["レース名", "開催", "R", "距離", "発走日", "発走時刻"];
const HORSE_HEADERS = ["枠番", "馬番", "馬名", "騎手"];
const aliases: Record<string, string> = {
  開催場: "開催", 競馬場: "開催", レース番号: "R", コース: "距離",
  日付: "発走日", 発走時間: "発走時刻", 時刻: "発走時刻",
  枠: "枠番", 騎手名: "騎手",
};

export function readCsvRows(raw: string): string[][] {
  if (raw.length > MAX_RACE_CSV) throw new Error("CSVは64KB以内にしてください");
  const input = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closed = false;
  const finishCell = () => { row.push(cell.trim()); cell = ""; closed = false; };
  for (const c of input + "\n") {
    if (quoted) {
      if (c === '"') { quoted = false; closed = true; }
      else cell += c;
    } else if (c === "," || c === "\n") {
      finishCell();
      if (c === "\n") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (c === '"') {
      if (closed) { cell += '"'; quoted = true; closed = false; }
      else if (!cell) quoted = true;
      else throw new Error("CSVの引用符を確認してください");
    } else {
      if (closed) throw new Error("CSVの引用符を確認してください");
      cell += c;
    }
  }
  if (quoted) throw new Error("CSVの引用符が閉じられていません");
  return rows;
}

function header(row: string[]): string[] {
  return row.map((key) => aliases[key] ?? key.normalize("NFKC"));
}

function fields(row: string[], keys: string[], required: string[]) {
  if (row.length !== keys.length || new Set(keys).size !== keys.length ||
      required.some((name) => !keys.includes(name))) {
    throw new Error("CSVの見出しや列数が正しくありません。ひな形を確認してください");
  }
  return (name: string) => row[keys.indexOf(name)] ?? "";
}

export function parseRaceImportCsv(raw: string): RaceImport {
  const [metaHeader, meta, horseHeader, ...entries] = readCsvRows(raw);
  if (!metaHeader || !meta || !horseHeader) {
    throw new Error("レース情報と出馬表が入ったCSVを指定してください");
  }

  const get = fields(meta, header(metaHeader), META_HEADERS);
  const title = get("レース名");
  const venue = get("開催");
  const raceNumber = get("R").normalize("NFKC");
  const distance = get("距離");
  const raceDate = get("発走日").normalize("NFKC").replace(/\//g, "-")
    .replace(/^(\d{4})-(\d{1,2})-(\d{1,2})$/, (_, y, m, d) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`);
  const startAt = normalizeTime(get("発走時刻").normalize("NFKC"));
  const start = startAt ? toStartAtMs(raceDate, startAt) : null;
  if (!title || !venue || !raceNumber || !distance || !startAt || start === null ||
      new Date(start + 9 * 3600000).toISOString().slice(0, 10) !== raceDate ||
      [title, venue, raceNumber, distance].some((value) => value.length > 120 || value.includes("\n"))) {
    throw new Error("レース情報の全項目を入力し、発走日（YYYY-MM-DD）と発走時刻（HH:MM・JST）を確認してください");
  }

  if (entries.length < 2 || entries.length > 18) throw new Error("出走馬は2〜18頭にしてください");
  const seen = new Set<number>();
  const keys = header(horseHeader);
  const horses = entries.map((row, index): Horse => {
    const get = fields(row, keys, ["馬番", "馬名", "騎手"]);
    const rawNum = get("馬番").normalize("NFKC");
    const rawWaku = get("枠番").normalize("NFKC");
    const num = Number(rawNum);
    const waku = rawWaku ? Number(rawWaku) : null;
    const name = get("馬名");
    const jockey = get("騎手");
    if (!/^\d{1,2}$/.test(rawNum) || num < 1 || num > 18 ||
        (waku !== null && (!/^[1-8]$/.test(rawWaku))) ||
        !name || [name, jockey].some((value) => value.length > 120 || value.includes("\n"))) {
      throw new Error(`出馬表の${index + 1}頭目の枠番・馬番・馬名・騎手を確認してください`);
    }
    if (seen.has(num)) throw new Error(`馬番${num}が重複しています`);
    seen.add(num);
    return { waku, num, name, jockey };
  });
  return { title, venue, raceNumber, distance, raceDate, startAt, horses: horses.sort((a, b) => a.num - b.num) };
}

export function formatRaceImportCsv(race: RaceImport): string {
  const encode = (value: string | number | null) => {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [
    META_HEADERS,
    [race.title, race.venue, race.raceNumber, race.distance, race.raceDate, race.startAt],
    HORSE_HEADERS,
    ...race.horses.map((h) => [h.waku, h.num, h.name, h.jockey]),
  ].map((row) => row.map(encode).join(",")).join("\r\n");
}

export const RACE_CSV_TEMPLATE = formatRaceImportCsv({
  title: "サンプルレース", venue: "中京", raceNumber: "11R", distance: "ダート1800m",
  raceDate: "2027-01-10", startAt: "15:40",
  horses: [{ waku: 1, num: 1, name: "サンプルホースA", jockey: "騎手A" },
    { waku: 2, num: 2, name: "サンプルホースB", jockey: "騎手B" }],
});
