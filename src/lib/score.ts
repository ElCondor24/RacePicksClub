import { gainForTicket } from "./tickets";
import type { Gains, Member, Ticket } from "./types";

export type ScorePreview = {
  memberId: string;
  name: string;
  ticketCount: number;
  hitCount: number;
  carryPt: number;
  grantPt: number;
  betPt: number;
  gainPt: number;
  totalPt: number;
};

/**
 * 取得PT表と突き合わせてレースのスコアを出す。
 *
 * レースごとに同じ「付与PT」が配られ、前回までの所持（持ち越し）と合わせて使える。
 *   合計PT = 持ち越しPT + 付与PT − 予想PT + 取得PT
 * 使わなかった分は所持として次のレースに持ち越す。
 *
 * 的中判定は着順ではなく「取得PT表にキーがあるか」で決めるので、同着も自然に処理される。
 * サーバー（確定時）と画面（プレビュー）で同じ関数を通す。
 */
export function buildScores(
  members: Member[],
  tickets: Ticket[],
  gains: Gains,
  grantPt: number,
): ScorePreview[] {
  const byMember = new Map<string, ScorePreview>();
  for (const member of members) {
    const carryPt = member.carryPt ?? 0;
    byMember.set(member.id, {
      memberId: member.id,
      name: member.name,
      ticketCount: 0,
      hitCount: 0,
      carryPt,
      grantPt,
      betPt: 0,
      gainPt: 0,
      totalPt: 0,
    });
  }
  for (const ticket of tickets) {
    const score = byMember.get(ticket.memberId);
    if (!score) continue;
    const gain = gainForTicket(gains, ticket.ticketType, ticket.combo, ticket.betPt);
    score.ticketCount += 1;
    score.betPt += ticket.betPt;
    score.gainPt += gain;
    if (gain > 0) score.hitCount += 1;
  }
  for (const score of byMember.values()) {
    score.totalPt = score.carryPt + score.grantPt - score.betPt + score.gainPt;
  }
  return [...byMember.values()];
}

/**
 * 折れ線用。持ち越し開始前は従来どおり合計PTを足し、開始後は各レースの合計PT（その時点の所持）をそのまま置く。
 * 参加していないレースは直前の値を維持する。
 */
export function holdingsSeries(
  races: { id: string }[],
  totalByRace: Map<string, number>,
  carryByRace: Map<string, number>,
): number[] {
  let walletMode = false;
  let cumulative = 0;
  let last = 0;
  const points = [0];
  for (const race of races) {
    const total = totalByRace.get(race.id);
    if (total === undefined) {
      points.push(walletMode ? last : cumulative);
      continue;
    }
    const carry = carryByRace.get(race.id) ?? 0;
    if (carry > 0 || walletMode) {
      walletMode = true;
      last = total;
      points.push(total);
    } else {
      cumulative += total;
      last = cumulative;
      points.push(cumulative);
    }
  }
  return points;
}
