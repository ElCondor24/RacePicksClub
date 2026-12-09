import { comboKey, isTicketType, MAX_MANUAL_BATCH, parseCombo } from "./tickets";
import type { Horse, PurchaseMode } from "./types";

export function parseManualTickets(type: unknown, input: unknown, amount: unknown, horses: Horse[], ptStep: number) {
  if (typeof type !== "string" || !isTicketType(type)) throw new Error("券種が不正です。");
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_MANUAL_BATCH) {
    throw new Error(`買い目は1回に${MAX_MANUAL_BATCH}点まで登録できます。`);
  }
  const validNumbers = new Set(horses.map((horse) => horse.num));
  const combos = input.map((combo) => {
    if (typeof combo !== "string" || combo.length > 20) throw new Error("買い目が不正です。");
    const nums = parseCombo(combo);
    if (nums.some((num) => !Number.isInteger(num) || !validNumbers.has(num))) throw new Error("馬番が不正です。");
    const key = comboKey(type, nums);
    if (key !== combo) throw new Error("買い目が不正です。");
    return key;
  });
  if (new Set(combos).size !== combos.length) throw new Error("同じ買い目が重複しています。");
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < ptStep || amount % ptStep !== 0) {
    throw new Error(`予想PTは${ptStep}PT単位で指定してください。`);
  }
  const total = amount * combos.length;
  if (!Number.isSafeInteger(total)) throw new Error("予想PTが上限を超えています。");
  return { type, combos, amount, total };
}

// A null mode belongs to a pre-upgrade race. Existing manually entered tickets
// must not start regenerating just because common auto allocation was enabled.
export const AUTO_AVAILABLE_SQL =
  "COALESCE(trim(r.auto_rules_json), '') != 'null'";
export const PURCHASE_MODE_SQL = `CASE WHEN NOT (${AUTO_AVAILABLE_SQL}) THEN 'manual'
  WHEN m.purchase_mode IS NOT NULL THEN m.purchase_mode
  WHEN EXISTS (SELECT 1 FROM tickets old WHERE old.race_id=r.id
    AND old.group_member_id=COALESCE(m.group_member_id,m.id) AND old.batch_id NOT GLOB 'auto-*') THEN 'manual'
  ELSE 'auto' END`;

export const RACE_MEMBER_FILTER = "r.id=? AND r.group_id=? AND COALESCE(m.group_member_id,m.id)=?";
export const MATCHED_RACE_MEMBER = "FROM race_members m JOIN races r ON r.id=m.race_id";
export const GROUP_MEMBER_FOR_ALLOCATION =
  "LEFT JOIN group_members gm ON gm.id=COALESCE(m.group_member_id,m.id) AND gm.group_id=r.group_id";
export function effectiveModeExists(mode: PurchaseMode) {
  return `EXISTS (SELECT 1 ${MATCHED_RACE_MEMBER} WHERE ${RACE_MEMBER_FILTER} AND (${PURCHASE_MODE_SQL})='${mode}')`;
}

// D1 enforces this in the same transaction as the balances/tickets read. That
// keeps simultaneous manual additions (including across races) from overspending.
export class AutoBudgetError extends Error {}

export function parseAutoBudget(value: string, step: number): number | null {
  const input = value.trim();
  if (!input) return null;
  const amount = Number(input);
  if (!/^\d+$/.test(input) || !Number.isSafeInteger(amount) || amount < step || amount % step !== 0) {
    throw new AutoBudgetError(`投入PTは${step}PT単位で指定してください。`);
  }
  return amount;
}

export function automaticBudget(preference: number | null, grantPt: number, limitPt: number, step: number) {
  const available = Math.floor(limitPt / step) * step;
  if (preference !== null && preference > available) {
    throw new AutoBudgetError(`投入PTが上限（${available}PT）を超えています。金額を見直してください。`);
  }
  return preference ?? Math.min(Math.floor(grantPt / step) * step, available);
}

export const TOTAL_BUDGET_SQL = `
  MAX(0, MIN(
    COALESCE(m.carry_pt,0) + COALESCE(r.max_bet_pt,5000),
    COALESCE(gm.balance_pt,0) + COALESCE(r.max_bet_pt,5000) - COALESCE((
      SELECT SUM(MAX(0, spend - grant_pt)) FROM (
        SELECT SUM(other.bet_pt) AS spend, COALESCE(other_r.max_bet_pt,5000) AS grant_pt
        FROM tickets other JOIN races other_r ON other_r.id=other.race_id
        WHERE other.group_member_id=COALESCE(m.group_member_id,m.id)
          AND other_r.group_id=r.group_id AND other_r.id!=r.id
          AND other_r.archived=0 AND other_r.settled_at IS NULL
        GROUP BY other.race_id
      )
    ),0)
  ))`;

export const REMAINING_MANUAL_SQL = `MAX(0, (${TOTAL_BUDGET_SQL}) - COALESCE((
    SELECT SUM(existing.bet_pt) FROM tickets existing
      WHERE existing.race_id=r.id AND existing.group_member_id=COALESCE(m.group_member_id,m.id)),0))`;
