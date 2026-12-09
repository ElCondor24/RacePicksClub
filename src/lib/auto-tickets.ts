import { MARKS } from "./marks";
import { comboKey, emptySelection, expand, isTicketType, ticketSpec } from "./tickets";
import type { Horse, TicketType } from "./types";

const POINT_STEP = 100;

export const LEGACY_AUTO_RULES = { quinella: 60, wide: 40 };
export const AUTO_RULE_OPTIONS = [
  ["win", "単勝"], ["place", "複勝"], ["quinella", "馬連"], ["wide", "ワイド"],
  ["exacta", "馬単"], ["trio", "三連複"], ["trifecta", "三連単"],
] as const;
export const DEFAULT_RULES = { win: 50, place: 0, quinella: 30, wide: 20, exacta: 0, trio: 0, trifecta: 0 };

export function validateAutoRules(rules: Record<string, number>) {
  const entries = Object.entries(rules);
  const invalid = entries.some(([type, percent]) =>
    !isTicketType(type) || !Number.isInteger(percent) || percent < 0 || percent > 100,
  );
  if (invalid || entries.reduce((sum, [, percent]) => sum + percent, 0) !== 100) {
    throw new Error("券種の配分は合計100%にしてください");
  }
}

function pickNumbers(horses: Horse[], marks: Record<string, string>) {
  const known = new Set(horses.map(({ num }) => String(num)));
  const uniqueMarks = new Set<string>();
  const partners: number[] = [];
  let axis: number | null = null;

  for (const [num, mark] of Object.entries(marks)) {
    if (!known.has(num) || !MARKS.some((allowed) => allowed === mark)) {
      throw new Error("印または馬番が不正です");
    }
    if (mark !== "△") {
      if (uniqueMarks.has(mark)) throw new Error("◎○▲は各1頭です");
      uniqueMarks.add(mark);
    }
    if (mark === "◎") axis = Number(num);
    else partners.push(Number(num));
  }
  return { axis, partners: partners.sort((a, b) => a - b) };
}

export function autoTickets(
  horses: Horse[],
  marks: Record<string, string>,
  budget: number,
  rules: Record<string, number> | null = DEFAULT_RULES,
  pointStep = POINT_STEP,
) {
  if (rules === null) return [];
  validateAutoRules(rules);
  if (!Number.isSafeInteger(pointStep) || pointStep < 1 ||
      !Number.isSafeInteger(budget) || budget < 0 || budget % pointStep !== 0) {
    throw new Error(`予算は${pointStep}PT単位です`);
  }
  if (budget === 0) return [];
  const { axis, partners } = pickNumbers(horses, marks);
  if (axis === null) return [];
  const axisNumbers = [axis];

  return (Object.entries(rules) as [TicketType, number][]).flatMap(([ticketType, percent]) => {
    if (percent === 0) return [];
    const combos = ticketSpec(ticketType).size === 1
      ? [comboKey(ticketType, axisNumbers)]
      : expand(ticketType, "nagashi", { ...emptySelection(ticketType), pool: axisNumbers, axis: axisNumbers, partners });
    if (combos.length === 0) return [];
    const betPt = Math.floor(((budget / pointStep) * percent) / (100 * combos.length)) * pointStep;
    return betPt ? combos.map((combo) => ({ ticketType, combo, betPt })) : [];
  });
}
