import { readCsvRows } from "./race-import-csv";
import { comboKey, isTicketType, TICKET_SPECS } from "./tickets";
import type { Gains, Results, TicketType } from "./types";

const NAME_TO_TYPE: Record<string, TicketType> = {
  単勝: "win",
  複勝: "place",
  馬連: "quinella",
  馬単: "exacta",
  ワイド: "wide",
  三連複: "trio",
  "3連複": "trio",
  "３連複": "trio",
  三連単: "trifecta",
  "3連単": "trifecta",
  "３連単": "trifecta",
};

export type ParsedResult = {
  gains: Gains;
  results: Results | null;
  rows: number;
  ignored: string[];
};

function splitCombo(value: string): number[] {
  return value
    .split(/[>\-→ー―‐・>／/]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => Number(part));
}

export function parseResultCsv(raw: string, horseNumbers?: readonly number[]): ParsedResult {
  const allowed = horseNumbers ? new Set(horseNumbers) : null;
  const validHorse = (num: number) => Number.isSafeInteger(num) && num > 0 && num <= 18 && (!allowed || allowed.has(num));
  const csvRows = readCsvRows(raw);
  const gains: Gains = { base: 100, order: [], gains: {} };
  const ignored: string[] = [];
  const placeOrder: number[] = [];
  let rows = 0;

  for (const [index, cols] of csvRows.entries()) {
    const fail = (reason: string): never => { throw new Error(`結果CSVの${index + 1}行目：${reason}`); };
    if (cols.length === 0 || !cols[0]) continue;
    const head = cols[0];

    if (head === "着順" || head === "着") {
      const nums = cols.slice(1).flatMap(splitCombo);
      if (gains.order.length || placeOrder.some(Boolean) || nums.length === 0 ||
          nums.some((num) => !validHorse(num)) || new Set(nums).size !== nums.length) {
        fail("着順の馬番または重複を確認してください");
      }
      gains.order = nums;
      continue;
    }

    const placeMatch = head.match(/^([123])着$/);
    if (placeMatch) {
      const num = Number(cols[1]);
      const position = Number(placeMatch[1]) - 1;
      if (gains.order.length || placeOrder[position] || placeOrder.includes(num) || !validHorse(num)) {
        fail("着順の馬番または重複を確認してください");
      }
      placeOrder[position] = num;
      continue;
    }

    const type = NAME_TO_TYPE[head] ?? (isTicketType(head) ? (head as TicketType) : null);
    if (!type) {
      if (!ignored.includes(head)) ignored.push(head);
      continue;
    }

    const nums = splitCombo(cols[1] ?? "");
    const rawValue = (cols[2] ?? "").normalize("NFKC").replace(/[,円]/g, "");
    const value = Number(rawValue);
    if (cols.length !== 3 || !/^\d+$/.test(rawValue) || !Number.isSafeInteger(value) ||
        nums.some((num) => !validHorse(num)) || new Set(nums).size !== nums.length) {
      fail("出走馬の番号と、0以上の整数の取得PTを指定してください");
    }

    let key: string;
    try {
      key = comboKey(type, nums);
    } catch {
      throw new Error(`結果CSVの${index + 1}行目：券種と馬番の組み合わせが一致しません`);
    }

    const bucket = gains.gains[type] ?? {};
    if (Object.hasOwn(bucket, key)) fail("同じ券種と組み合わせが重複しています");
    bucket[key] = value;
    gains.gains[type] = bucket;
    rows += 1;
  }

  if (gains.order.length === 0 && placeOrder.filter(Boolean).length > 0) {
    gains.order = placeOrder.filter(Boolean);
  }

  const [first, second, third] = gains.order;
  const results =
    first && second && third && new Set([first, second, third]).size === 3
      ? { first, second, third }
      : null;

  if (rows === 0) {
    throw new Error("CSVから払戻の行を1つも読み取れませんでした");
  }

  return { gains, results, rows, ignored };
}

export const RESULT_CSV_EXAMPLE = `着順,7,3,11
単勝,7,320
複勝,7,150
複勝,3,210
複勝,11,480
馬連,3-7,1240
ワイド,3-7,420
ワイド,7-11,650
ワイド,3-11,1180
馬単,7-3,2680
三連複,3-7-11,5420
三連単,7-3-11,28900`;

export const SUPPORTED_TICKET_NAMES = TICKET_SPECS.map((spec) => spec.label).join("・");
