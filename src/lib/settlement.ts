import type { ScorePreview } from "./score";
import type { Gains, Results } from "./types";

export const ALREADY_SETTLED = "このレースは既に確定済みです";

export type Settlement = {
  raceId: string;
  groupId: string;
  gains: Gains;
  results: Results | null;
  scores: ScorePreview[];
  now: number;
};

export async function commitSettlement(db: D1Database, input: Settlement): Promise<void> {
  const { raceId, groupId, gains, results, scores, now } = input;
  const attemptId = crypto.randomUUID();
  // Deny subordinate writes from any batch that did not claim this race.
  // D1 applies the claim, scores, and balance changes as one transaction.
  const claimed = `EXISTS (SELECT 1 FROM races WHERE id = ? AND group_id = ? AND settlement_token = ?)`;
  const claim = db.prepare(
    `UPDATE races SET gains_json = ?, results_json = ?, archived = 1, settled_at = ?, settlement_token = ?
     WHERE id = ? AND group_id = ? AND archived = 0 AND settled_at IS NULL
       AND start_at_ms IS NOT NULL AND start_at_ms <= ?`,
  ).bind(JSON.stringify(gains), results ? JSON.stringify(results) : null, now, attemptId, raceId, groupId, now);

  const scoreWrites = scores.map((score) => db.prepare(
    `INSERT INTO race_scores (race_id, group_member_id, ticket_count, hit_count, carry_pt, grant_pt, bet_pt, gain_pt, total_pt, settled_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${claimed}
     ON CONFLICT(race_id, group_member_id) DO UPDATE SET
       ticket_count = excluded.ticket_count, hit_count = excluded.hit_count,
       carry_pt = excluded.carry_pt, grant_pt = excluded.grant_pt, bet_pt = excluded.bet_pt,
       gain_pt = excluded.gain_pt, total_pt = excluded.total_pt, settled_at = excluded.settled_at`,
  ).bind(raceId, score.memberId, score.ticketCount, score.hitCount, score.carryPt, score.grantPt, score.betPt,
    score.gainPt, score.totalPt, now, raceId, groupId, attemptId));
  const balanceWrites = scores.map((score) => db.prepare(
    `UPDATE group_members SET balance_pt = balance_pt + ? WHERE id = ? AND group_id = ? AND ${claimed}`,
  ).bind(score.grantPt - score.betPt + score.gainPt, score.memberId, groupId, raceId, groupId, attemptId));

  const [outcome] = await db.batch([claim, ...scoreWrites, ...balanceWrites]);
  if (outcome.meta.changes !== 1) throw new Error(ALREADY_SETTLED);
}
