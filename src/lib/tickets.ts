import type { Gains, TicketType } from "./types";

export const MAX_MANUAL_BATCH = 500;

export type TicketSpec = {
  type: TicketType;
  label: string;
  size: number;
  ordered: boolean;
};

export const TICKET_SPECS: TicketSpec[] = [
  { type: "win", label: "単勝", size: 1, ordered: false },
  { type: "place", label: "複勝", size: 1, ordered: false },
  { type: "quinella", label: "馬連", size: 2, ordered: false },
  { type: "exacta", label: "馬単", size: 2, ordered: true },
  { type: "wide", label: "ワイド", size: 2, ordered: false },
  { type: "trio", label: "三連複", size: 3, ordered: false },
  { type: "trifecta", label: "三連単", size: 3, ordered: true },
];

const SPEC_BY_TYPE = new Map(TICKET_SPECS.map((spec) => [spec.type, spec]));

export function ticketSpec(type: TicketType): TicketSpec {
  const spec = SPEC_BY_TYPE.get(type);
  if (!spec) throw new Error(`券種が不正です: ${type}`);
  return spec;
}

export function isTicketType(value: string): value is TicketType {
  return SPEC_BY_TYPE.has(value as TicketType);
}

export function ticketLabel(type: TicketType): string {
  return ticketSpec(type).label;
}

/** 買い目を保存用のキーに正規化する。順序ありは着順のまま `>`、順序なしは昇順で `-`。 */
export function comboKey(type: TicketType, nums: number[]): string {
  const spec = ticketSpec(type);
  if (nums.length !== spec.size) {
    throw new Error(`${spec.label}は${spec.size}頭で指定してください`);
  }
  if (new Set(nums).size !== nums.length) {
    throw new Error("同じ馬番が重複しています");
  }
  return spec.ordered ? nums.join(">") : [...nums].sort((a, b) => a - b).join("-");
}

export function parseCombo(combo: string): number[] {
  return combo.split(/[>-]/).map((part) => Number(part));
}

/** 画面表示用。順序ありは矢印でつなぐ。 */
export function formatCombo(type: TicketType, combo: string): string {
  return ticketSpec(type).ordered ? parseCombo(combo).join(" → ") : combo;
}

export type SelectionMode = "normal" | "box" | "nagashi" | "formation";

export const MODE_LABELS: Record<SelectionMode, string> = {
  normal: "通常",
  box: "ボックス",
  nagashi: "ながし",
  formation: "フォーメーション",
};

export function availableModes(type: TicketType): SelectionMode[] {
  return ticketSpec(type).size === 1
    ? ["normal"]
    : ["normal", "box", "nagashi", "formation"];
}

export type Selection = {
  /** normal / formation で使う、着順ごとの列。長さは券種の size。 */
  cols: number[][];
  /** box で使う馬のプール。size が 1 の券種でもこれを使う。 */
  pool: number[];
  /** ながしの軸。 */
  axis: number[];
  /** ながしの相手。 */
  partners: number[];
  /** 順序ありのながしで、軸を何着に置くか（1 始まり）。 */
  axisPos: number;
  /** 順序なしのながしで、1つの買い目に軸を何頭入れるか。 */
  axisCount: number;
};

/** 順序なしのながしで指定できる軸の頭数。1点に相手が最低1頭は要る。 */
export function axisCountOptions(type: TicketType): number[] {
  const spec = ticketSpec(type);
  if (spec.ordered || spec.size < 3) return [];
  return Array.from({ length: spec.size - 1 }, (_, i) => i + 1);
}

export function emptySelection(type: TicketType): Selection {
  return {
    cols: Array.from({ length: ticketSpec(type).size }, () => []),
    pool: [],
    axis: [],
    partners: [],
    axisPos: 1,
    axisCount: 1,
  };
}

function combinations(items: number[], k: number): number[][] {
  if (k === 0) return [[]];
  if (items.length < k) return [];
  const out: number[][] = [];
  const walk = (start: number, current: number[]) => {
    if (current.length === k) {
      out.push([...current]);
      return;
    }
    for (let i = start; i < items.length; i += 1) {
      current.push(items[i]);
      walk(i + 1, current);
      current.pop();
    }
  };
  walk(0, []);
  return out;
}

function permutations(items: number[], k: number): number[][] {
  if (k === 0) return [[]];
  const out: number[][] = [];
  const used = new Set<number>();
  const walk = (current: number[]) => {
    if (current.length === k) {
      out.push([...current]);
      return;
    }
    for (const item of items) {
      if (used.has(item)) continue;
      used.add(item);
      current.push(item);
      walk(current);
      current.pop();
      used.delete(item);
    }
  };
  walk([]);
  return out;
}

/** 列の直積。1行のなかで同じ馬番が重複するものは捨てる。 */
function product(cols: number[][]): number[][] {
  if (cols.some((col) => col.length === 0)) return [];
  const out: number[][] = [];
  const walk = (index: number, current: number[]) => {
    if (index === cols.length) {
      out.push([...current]);
      return;
    }
    for (const num of cols[index]) {
      if (current.includes(num)) continue;
      current.push(num);
      walk(index + 1, current);
      current.pop();
    }
  };
  walk(0, []);
  return out;
}

/**
 * 選び方に応じて買い目を展開し、正規化済みのキーを重複なしで返す。
 * 画面でもサーバーでも同じ関数を通す。
 */
export function expand(
  type: TicketType,
  mode: SelectionMode,
  selection: Selection,
): string[] {
  const spec = ticketSpec(type);
  let rows: number[][] = [];

  if (spec.size === 1) {
    // 単勝・複勝は馬を選んだ数がそのまま点数になる
    rows = [...new Set(selection.pool)].map((num) => [num]);
  } else if (mode === "box") {
    const pool = [...new Set(selection.pool)];
    rows = spec.ordered ? permutations(pool, spec.size) : combinations(pool, spec.size);
  } else if (mode === "nagashi") {
    const axis = [...new Set(selection.axis)];
    const partners = [...new Set(selection.partners)];
    if (axis.length === 0 || partners.length === 0) {
      rows = [];
    } else if (spec.ordered) {
      // 軸を指定した着順に置き、残りの着順を相手で埋める。
      // 同じ馬が2度出る並びだけを落とすので、軸と相手が重なっていても
      // 軸1,2 × 相手1,2 → 1→2, 2→1 のように組み合わせが出る。
      const pos = Math.min(Math.max(selection.axisPos, 1), spec.size);
      const cols = Array.from({ length: spec.size }, (_, i) => (i === pos - 1 ? axis : partners));
      rows = product(cols);
    } else {
      // 順序なしは「軸から axisCount 頭、残りを相手から」。
      // 軸を複数選んだときは、その中の組み合わせごとに相手を流す。
      // 例）馬連 軸1,2 × 相手3,4 → 1-3, 1-4, 2-3, 2-4
      const count = Math.min(Math.max(selection.axisCount || 1, 1), spec.size - 1);
      rows = combinations(axis, count).flatMap((head) => {
        const rest = partners.filter((num) => !head.includes(num));
        return combinations(rest, spec.size - count).map((tail) => [...head, ...tail]);
      });
    }
  } else {
    // normal / formation: どちらも列で指定する。normal は各列 1 頭に制限した formation。
    rows = product(selection.cols.map((col) => [...new Set(col)]));
  }

  const seen = new Set<string>();
  const keys: string[] = [];
  for (const row of rows) {
    if (row.length !== spec.size) continue;
    if (new Set(row).size !== row.length) continue;
    const key = comboKey(type, row);
    if (seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/** 1点あたりの取得PT。gains は base PT あたりの値なので、乗せたPTで按分する。 */
export function gainForTicket(
  gains: Gains,
  type: TicketType,
  combo: string,
  betPt: number,
): number {
  const value = gains.gains[type]?.[combo];
  if (!value) return 0;
  const base = gains.base > 0 ? gains.base : 100;
  return Math.floor((value * betPt) / base);
}

export function formatPt(value: number): string {
  return value.toLocaleString("ja-JP");
}

export function formatSignedPt(value: number): string {
  if (value > 0) return `+${value.toLocaleString("ja-JP")}`;
  if (value < 0) return `−${Math.abs(value).toLocaleString("ja-JP")}`;
  return "0";
}
