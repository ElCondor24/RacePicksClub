import { autoTickets } from "./auto-tickets";
import { isBeforeDeadline, toStartAtMs } from "./deadline";
import { applyMark, MARKS } from "./marks";
import { parseRaceImportCsv } from "./race-import-csv";
import { comboKey, isTicketType, MAX_MANUAL_BATCH, parseCombo, ticketSpec } from "./tickets";
import type { Member, Pick, RaceDetail, Ticket, TicketType } from "./types";

const STEP = 100;
const MAX_TICKETS = 500;
const MAX_COMMENT = 300;
type Bet = { ticketType: TicketType; combo: string; betPt: number };
type Player = { marks: Record<string, string>; comment: string; manual: boolean; budget: number | null; bets: Bet[] };
export type Plays = Record<string, Player>;
type DemoRaceInput = { csv: string; memberIds: string[]; grantPt: number; autoRules: Record<string, number> | null; plays?: Plays };
type Command =
  | { kind: "mark"; num: number; mark: string }
  | { kind: "comment"; comment: string }
  | { kind: "manual" }
  | { kind: "budget"; value: string }
  | { kind: "add"; ticketType: string; combos: string[]; pt: number }
  | { kind: "remove"; ticketId: string };

function emptyPlayer(): Player {
  return { marks: {}, comment: "", manual: false, budget: null, bets: [] };
}
function validPt(pt: unknown, limit: number): pt is number {
  return typeof pt === "number" && Number.isSafeInteger(pt) && pt >= STEP && pt <= limit && pt % STEP === 0;
}
function validCombo(type: TicketType, combo: string, horses: Set<number>) {
  const nums = parseCombo(combo);
  return nums.length === ticketSpec(type).size && new Set(nums).size === nums.length &&
    nums.every((n) => horses.has(n)) && comboKey(type, nums) === combo;
}
function key(bet: Bet) { return bet.ticketType + ":" + bet.combo; }
function sum(bets: Bet[]) { return bets.reduce((total, b) => total + b.betPt, 0); }
function ticketId(memberId: string, bet: Bet) { return memberId + ":" + key(bet); }

export function readDemoPlays(raw: unknown, race: DemoRaceInput): Plays {
  const horses = new Set(parseRaceImportCsv(race.csv).horses.map((h) => h.num));
  const out: Plays = {};
  if (!raw || typeof raw !== "object") return out;
  for (const id of race.memberIds) {
    const p = (raw as Partial<Plays>)[id];
    if (!p || typeof p !== "object") continue;
    const data = emptyPlayer();
    data.manual = p.manual === true;
    data.budget = validPt(p.budget, race.grantPt) ? p.budget : null;
    data.comment = typeof p.comment === "string" ? p.comment.slice(0, MAX_COMMENT) : "";
    for (const num of horses) {
      const mark = p.marks?.[String(num)];
      if (MARKS.some((m) => m === mark)) data.marks = applyMark(data.marks, num, mark);
    }
    if ((!race.autoRules || data.manual) && Array.isArray(p.bets)) {
      const seen = new Set<string>();
      let used = 0;
      for (const bet of p.bets.slice(0, MAX_TICKETS)) {
        if (!bet || typeof bet.combo !== "string" || bet.combo.length > 14 ||
            !isTicketType(bet.ticketType) || !validCombo(bet.ticketType, bet.combo, horses) ||
            !validPt(bet.betPt, race.grantPt - used) || seen.has(key(bet))) continue;
        seen.add(key(bet));
        used += bet.betPt;
        data.bets.push({ ticketType: bet.ticketType, combo: bet.combo, betPt: bet.betPt });
      }
    }
    out[id] = data;
  }
  return out;
}

export function demoRaceDetail(draft: DemoRaceInput, index: number): RaceDetail {
  const race = parseRaceImportCsv(draft.csv);
  return { ...race, id: String(index), groupId: "browser-demo", startAtMs: toStartAtMs(race.raceDate, race.startAt),
    autoRules: draft.autoRules, grantPt: draft.grantPt, ptStep: STEP,
    results: null, gains: null, archived: false, settledAt: null, createdAt: 0 };
}

function betsFor(race: RaceDetail, player: Player): Bet[] {
  return race.autoRules && !player.manual
    ? autoTickets(race.horses, player.marks, player.budget ?? race.grantPt, race.autoRules, STEP)
    : player.bets;
}

export function demoRaceView(draft: DemoRaceInput, index: number, names: { id: string; name: string }[]) {
  const race = demoRaceDetail(draft, index);
  const picks: Pick[] = [];
  const members: Member[] = [];
  const tickets: Ticket[] = [];
  for (const [sortOrder, id] of draft.memberIds.entries()) {
    const player = draft.plays?.[id] ?? emptyPlayer();
    const bets = betsFor(race, player);
    members.push({ id, name: names.find((m) => m.id === id)?.name ?? id, sortOrder, carryPt: 0,
      purchaseLimitPt: race.grantPt, remainingPt: race.grantPt - sum(bets), autoBudgetPt: player.budget,
      purchaseMode: race.autoRules && !player.manual ? "auto" : "manual" });
    picks.push({ memberId: id, marks: player.marks, comment: player.comment });
    tickets.push(...bets.map((b) => ({ ...b, memberId: id, id: ticketId(id, b), batchId: ticketId(id, b), createdAt: 0 })));
  }
  return { race, members, picks, tickets };
}

export function playDemoRace(draft: DemoRaceInput, id: string, command: Command, now: number): Plays {
  const race = demoRaceDetail(draft, 0);
  if (!isBeforeDeadline(race.startAtMs, now)) throw new Error("締切のため、予想と買い目は変更できません");
  if (!draft.memberIds.includes(id)) throw new Error("参加メンバーを選んでください");
  const previous = draft.plays?.[id] ?? emptyPlayer();
  let next = { ...previous };
  const auto = Boolean(race.autoRules && !previous.manual);
  switch (command.kind) {
    case "mark":
      if (!race.horses.some((h) => h.num === command.num) ||
          (command.mark !== "" && !MARKS.some((m) => m === command.mark))) throw new Error("印または馬番が不正です");
      next.marks = applyMark(previous.marks, command.num, command.mark);
      break;
    case "comment": next.comment = command.comment.trim().slice(0, MAX_COMMENT); break;
    case "manual":
      if (!auto) throw new Error("すでに手動です");
      next = { ...previous, manual: true, bets: betsFor(race, previous) };
      break;
    case "budget": {
      if (!auto) throw new Error("自動のときだけ投入PTを設定できます");
      const value = command.value.trim();
      const budget = value === "" ? null : Number(value);
      if (budget !== null && (!/^\d+$/.test(value) || !validPt(budget, race.grantPt))) throw new Error("付与PTの範囲内で100PT単位で指定してください");
      next.budget = budget;
      break;
    }
    case "add": {
      if (auto) throw new Error("手動に切り替えてください");
      const { ticketType, combos, pt } = command;
      if (!isTicketType(ticketType) || !combos.length || combos.length > MAX_MANUAL_BATCH ||
          combos.length + previous.bets.length > MAX_TICKETS ||
          new Set(combos).size !== combos.length || !validPt(pt, Math.floor((race.grantPt - sum(previous.bets)) / combos.length))) {
        throw new Error("残りPTと買い目の件数を確認してください");
      }
      const used = new Set(previous.bets.map(key));
      const horses = new Set(race.horses.map((h) => h.num));
      const extra = combos.map((combo) => {
        const bet = { ticketType, combo, betPt: pt };
        if (!validCombo(ticketType, combo, horses) || used.has(key(bet))) throw new Error("組み合わせが不正か、登録済みです");
        return bet;
      });
      next.bets = [...previous.bets, ...extra];
      break;
    }
    case "remove":
      if (auto) throw new Error("自動配分の買い目は印から更新します");
      next.bets = previous.bets.filter((b) => ticketId(id, b) !== command.ticketId);
      break;
  }
  return { ...draft.plays, [id]: next };
}
