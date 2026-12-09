export const MARKS = ["◎", "○", "▲", "△"] as const;
export type Mark = (typeof MARKS)[number];

export const MARK_OPTIONS = [
  { value: "", label: "なし" },
  { value: "◎", label: "◎ 本命" },
  { value: "○", label: "○ 対抗" },
  { value: "▲", label: "▲ 単穴" },
  { value: "△", label: "△ 連下" },
] as const;

const UNIQUE = new Set(["◎", "○", "▲"]);

export function applyMark(
  marks: Record<string, string>,
  horseNum: number,
  mark: string,
): Record<string, string> {
  const key = String(horseNum);
  const next = { ...marks };
  if (!mark) {
    delete next[key];
    return next;
  }
  if (UNIQUE.has(mark)) {
    for (const [num, existing] of Object.entries(next)) {
      if (existing === mark && num !== key) delete next[num];
    }
  }
  next[key] = mark;
  return next;
}

export function markClass(mark: string): string {
  if (mark === "◎") return "text-[#ff6b6b] font-extrabold";
  if (mark === "○") return "text-[#6ea8ff] font-extrabold";
  if (mark === "▲") return "text-[#ffb347] font-bold";
  if (mark === "△") return "text-[#d8d2c8] font-bold";
  return "text-[#888]";
}
