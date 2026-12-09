import { getCloudflareContext } from "@opennextjs/cloudflare";
import { newGroupId, newMemberId, newRaceId, newTicketId } from "./ids";
import { canRegisterResult, isBeforeDeadline, toStartAtMs } from "./deadline";
import { PredictionClosedError, PredictionConflictError } from "./prediction-lock";
import { applyMark, MARKS } from "./marks";
import { parseResultCsv } from "./parse-result-csv";
import { ALREADY_SETTLED, commitSettlement } from "./settlement";
import { autoTickets, LEGACY_AUTO_RULES } from "./auto-tickets";
import { gainForTicket, isTicketType } from "./tickets";
import {
  AutoBudgetError, automaticBudget, effectiveModeExists, GROUP_MEMBER_FOR_ALLOCATION, MATCHED_RACE_MEMBER,
  parseAutoBudget, parseManualTickets, PURCHASE_MODE_SQL, RACE_MEMBER_FILTER,
  REMAINING_MANUAL_SQL, TOTAL_BUDGET_SQL,
} from "./purchase";
import { buildScores, holdingsSeries } from "./score";
import type {
  Gains,
  GroupAccessMode,
  GroupBundle,
  GroupMember,
  Horse,
  Member,
  MemberTotal,
  Pick,
  PurchaseMode,
  RaceDetail,
  RaceScore,
  RaceSummary,
  Results,
  Ticket,
  TicketType,
} from "./types";

export async function getD1(): Promise<D1Database> {
  const { env } = await getCloudflareContext({ async: true });
  const rawDB = env.DB;
  if (!rawDB) throw new Error("D1 の DB バインディングがありません");
  // D1のテーブルと締切トリガーは、デプロイ前のマイグレーションで用意する。
  return {
    prepare(sql: string) {
      return rawDB.prepare(sql.replace(/\b(groups|races|race_members|picks|group_members|tickets|race_scores)\b/g, "yh_$1"));
    },
    batch: rawDB.batch.bind(rawDB),
  } as D1Database;
}

function toGroupMember(raw: Record<string, unknown>): GroupMember {
  return {
    id: String(raw.id),
    name: String(raw.name),
    sortOrder: Number(raw.sort_order ?? 0),
    active: Number(raw.active ?? 1) === 1,
    balancePt: Number(raw.balance_pt ?? 0),
  };
}

function toRaceSummary(raw: Record<string, unknown>): RaceSummary {
  return {
    id: String(raw.id),
    title: String(raw.title),
    venue: String(raw.venue ?? ""),
    raceNumber: String(raw.race_number ?? ""),
    raceDate: String(raw.race_date ?? ""),
    distance: String(raw.distance ?? ""),
    startAt: String(raw.start_at ?? ""),
    startAtMs: raw.start_at_ms === null || raw.start_at_ms === undefined ? null : Number(raw.start_at_ms),
    grantPt: Number(raw.max_bet_pt ?? 5000),
    ptStep: Number(raw.pt_step ?? 100),
    createdAt: Number(raw.created_at),
    archived: Number(raw.archived) === 1,
    settledAt: raw.settled_at === null || raw.settled_at === undefined ? null : Number(raw.settled_at),
    pickCount: Number(raw.pick_count ?? 0),
    memberCount: Number(raw.member_count ?? 0),
    ticketMemberCount: Number(raw.ticket_member_count ?? 0),
    topPayoutName: raw.top_payout_name == null ? null : String(raw.top_payout_name),
    topPayoutPt: raw.top_payout_pt == null ? null : Number(raw.top_payout_pt),
  };
}

function toTicket(raw: Record<string, unknown>): Ticket {
  return {
    id: String(raw.id),
    memberId: String(raw.group_member_id),
    ticketType: String(raw.ticket_type) as TicketType,
    combo: String(raw.combo),
    betPt: Number(raw.bet_pt),
    batchId: String(raw.batch_id),
    createdAt: Number(raw.created_at),
  };
}

function toRaceScore(raw: Record<string, unknown>): RaceScore {
  return {
    raceId: String(raw.race_id),
    memberId: String(raw.group_member_id),
    ticketCount: Number(raw.ticket_count),
    hitCount: Number(raw.hit_count),
    carryPt: Number(raw.carry_pt ?? 0),
    grantPt: Number(raw.grant_pt ?? 0),
    betPt: Number(raw.bet_pt),
    gainPt: Number(raw.gain_pt),
    totalPt: Number(raw.total_pt),
    settledAt: Number(raw.settled_at),
  };
}

const RACE_LIST_SQL = `
  SELECT r.id, r.title, r.venue, r.race_number, r.race_date, r.distance, r.start_at,
         r.start_at_ms, r.max_bet_pt, r.pt_step, r.archived, r.settled_at, r.created_at,
         (SELECT COUNT(*) FROM picks p WHERE p.race_id = r.id AND p.marks_json != '{}') AS pick_count,
         (SELECT COUNT(*) FROM race_members m WHERE m.race_id = r.id) AS member_count,
         (SELECT COUNT(DISTINCT t.group_member_id) FROM tickets t WHERE t.race_id = r.id) AS ticket_member_count,
         winner.name AS top_payout_name, best.gain_pt AS top_payout_pt
  FROM races r
  LEFT JOIN race_scores best ON r.archived = 1 AND best.race_id = r.id AND best.group_member_id = (
    SELECT rs.group_member_id FROM race_scores rs
    JOIN group_members gm ON gm.id = rs.group_member_id AND gm.group_id = r.group_id
    WHERE rs.race_id = r.id
    ORDER BY rs.gain_pt DESC, gm.sort_order, gm.id LIMIT 1
  )
  LEFT JOIN group_members winner ON winner.id = best.group_member_id
  WHERE r.group_id = ? ORDER BY r.created_at DESC`;

export async function createGroup(accountId: string, mode: GroupAccessMode): Promise<string> {
  const db = await getD1();
  const id = newGroupId();
  const now = Date.now();
  // Both access modes require an active account with explicit creation permission. The group and first
  // membership commit together; the group's setting never changes credentials.
  const [created] = await db.batch([
    db.prepare(
      `INSERT INTO groups (id, created_at, access_mode)
       SELECT ?, ?, ? FROM yh_login_accounts a
       JOIN yh_password_credentials p ON p.account_id = a.id
       WHERE a.id = ? AND a.active = 1 AND a.can_create_groups = 1`,
    ).bind(id, now, mode, accountId),
    db.prepare(
      `INSERT INTO group_members (id, group_id, name, sort_order, created_at, wallet_seeded, account_id, role)
       SELECT ?, ?, a.display_name, 0, ?, 1, a.id, 'admin' FROM yh_login_accounts a
       WHERE a.id = ? AND EXISTS (SELECT 1 FROM groups WHERE id = ?)`,
    ).bind(newMemberId(), id, now, accountId, id),
  ]);
  if (created.meta.changes !== 1) throw new Error("グループを作成する権限がありません。");
  return id;
}

export async function getGroup(groupId: string): Promise<GroupBundle | null> {
  const db = await getD1();
  const group = await db.prepare("SELECT id FROM groups WHERE id = ?").bind(groupId).first();
  if (!group) return null;

  const [racesRes, membersRes, totalsRes] = await db.batch([
    db.prepare(RACE_LIST_SQL).bind(groupId),
    db
      .prepare(
        "SELECT id, name, sort_order, active, balance_pt FROM group_members WHERE group_id = ? ORDER BY sort_order, rowid",
      )
      .bind(groupId),
    db
      .prepare(
        `SELECT rs.group_member_id,
                COUNT(*) AS race_count,
                SUM(CASE WHEN rs.hit_count > 0 THEN 1 ELSE 0 END) AS hit_races,
                SUM(rs.ticket_count) AS ticket_count,
                SUM(rs.hit_count) AS hit_count,
                SUM(rs.grant_pt) AS grant_pt,
                SUM(rs.bet_pt) AS bet_pt,
                SUM(rs.gain_pt) AS gain_pt,
                SUM(rs.total_pt) AS total_pt,
                MAX(rs.gain_pt) AS best_gain_pt
         FROM race_scores rs
         JOIN races r ON r.id = rs.race_id
         WHERE r.group_id = ?
         GROUP BY rs.group_member_id`,
      )
      .bind(groupId),
  ]);

  const races = (racesRes.results ?? []).map((raw) => toRaceSummary(raw as Record<string, unknown>));
  const members = (membersRes.results ?? []).map((raw) => toGroupMember(raw as Record<string, unknown>));

  const totalsByMember = new Map<string, Record<string, unknown>>();
  for (const raw of totalsRes.results ?? []) {
    const row = raw as Record<string, unknown>;
    totalsByMember.set(String(row.group_member_id), row);
  }

  const totals: MemberTotal[] = members.map((member) => {
    const row = totalsByMember.get(member.id);
    return {
      member,
      races: Number(row?.race_count ?? 0),
      hitRaces: Number(row?.hit_races ?? 0),
      ticketCount: Number(row?.ticket_count ?? 0),
      hitCount: Number(row?.hit_count ?? 0),
      grantPt: Number(row?.grant_pt ?? 0),
      betPt: Number(row?.bet_pt ?? 0),
      gainPt: Number(row?.gain_pt ?? 0),
      balancePt: member.balancePt,
      bestGainPt: Number(row?.best_gain_pt ?? 0),
    };
  });
  totals.sort((a, b) => b.balancePt - a.balancePt || a.member.sortOrder - b.member.sortOrder);

  return { id: groupId, races, members, totals };
}

export async function listGroupMembers(
  groupId: string,
  includeInactive = true,
): Promise<GroupMember[]> {
  const db = await getD1();
  const sql = includeInactive
    ? "SELECT id, name, sort_order, active, balance_pt FROM group_members WHERE group_id = ? ORDER BY sort_order, rowid"
    : "SELECT id, name, sort_order, active, balance_pt FROM group_members WHERE group_id = ? AND active = 1 ORDER BY sort_order, rowid";
  const res = await db.prepare(sql).bind(groupId).all();
  return (res.results ?? []).map((raw) => toGroupMember(raw as Record<string, unknown>));
}

export async function addGroupMember(groupId: string, name: string): Promise<string> {
  const db = await getD1();
  const group = await db.prepare("SELECT id FROM groups WHERE id = ?").bind(groupId).first();
  if (!group) throw new Error("グループが見つかりません");
  const existing = await db
    .prepare("SELECT id FROM group_members WHERE group_id = ? AND name = ?")
    .bind(groupId, name)
    .first<{ id: string }>();
  if (existing) throw new Error(`「${name}」は既にいます`);
  const next = await db
    .prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM group_members WHERE group_id = ?")
    .bind(groupId)
    .first<{ next: number }>();
  const id = newMemberId();
  await db
    .prepare(
      "INSERT INTO group_members (id, group_id, name, sort_order, active, created_at, balance_pt, wallet_seeded) VALUES (?, ?, ?, ?, 1, ?, 0, 1)",
    )
    .bind(id, groupId, name, Number(next?.next ?? 0), Date.now())
    .run();
  return id;
}

export async function renameGroupMember(
  groupId: string,
  memberId: string,
  name: string,
): Promise<void> {
  const db = await getD1();
  const clash = await db
    .prepare("SELECT id FROM group_members WHERE group_id = ? AND name = ? AND id != ?")
    .bind(groupId, name, memberId)
    .first<{ id: string }>();
  if (clash) throw new Error(`「${name}」は既にいます`);
  await db
    .prepare("UPDATE group_members SET name = ? WHERE id = ? AND group_id = ?")
    .bind(name, memberId, groupId)
    .run();
}

export async function setGroupMemberActive(
  groupId: string,
  memberId: string,
  active: boolean,
): Promise<void> {
  const db = await getD1();
  const result = await db.prepare(
    `UPDATE group_members SET active = ? WHERE id = ? AND group_id = ?
      AND (? = 1 OR role <> 'admin' OR NOT EXISTS (
        SELECT 1 FROM groups WHERE id = group_members.group_id AND access_mode = 'login_required'
      ) OR EXISTS (
        SELECT 1 FROM group_members gm JOIN yh_login_accounts a ON a.id = gm.account_id
        JOIN yh_password_credentials p ON p.account_id = a.id
        WHERE gm.group_id = group_members.group_id AND gm.id <> group_members.id
          AND gm.role = 'admin' AND gm.active = 1 AND a.active = 1
      ))`,
  ).bind(active ? 1 : 0, memberId, groupId, active ? 1 : 0).run();
  if (result.meta.changes !== 1) throw new Error("対象のメンバーが存在しないか、最後の管理者のため無効にできません。");
}

export async function createRace(input: {
  groupId: string;
  title: string;
  venue: string;
  raceNumber: string;
  raceDate: string;
  distance: string;
  startAt: string;
  horses: Horse[];
  memberIds: string[];
  newNames: string[];
  grantPt: number;
  autoRules: Record<string, number> | null;
}): Promise<string> {
  const db = await getD1();
  const group = await db.prepare("SELECT id FROM groups WHERE id = ?").bind(input.groupId).first();
  if (!group) throw new Error("グループが見つかりません");

  const membersRes = input.memberIds.length ? await db
    .prepare(
      `SELECT id, name, sort_order, balance_pt FROM group_members
       WHERE group_id = ? AND active = 1 AND id IN (${input.memberIds.map(() => "?").join(",")})
       ORDER BY sort_order, rowid`,
    )
    .bind(input.groupId, ...input.memberIds)
    .all() : null;
  const members = (membersRes?.results ?? []) as {
    id: string;
    name: string;
    sort_order: number;
    balance_pt: number;
  }[];
  if (members.length !== input.memberIds.length) {
    throw new Error("参加メンバーの指定が不正です");
  }

  const id = newRaceId();
  const statements = [
    db
      .prepare(
        `INSERT INTO races (id, group_id, race_date, title, venue, race_number, distance, start_at,
                            start_at_ms, max_bet_pt, pt_step, horses_json, archived, created_at, auto_rules_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 100, ?, 0, ?, ?)`,
      )
      .bind(
        id,
        input.groupId,
        input.raceDate,
        input.title,
        input.venue,
        input.raceNumber,
        input.distance,
        input.startAt,
        toStartAtMs(input.raceDate, input.startAt),
        input.grantPt,
        JSON.stringify(input.horses),
        Date.now(),
        JSON.stringify(input.autoRules),
      ),
  ];
  if (input.newNames.length) {
    const registered = await db.prepare("SELECT name, sort_order FROM group_members WHERE group_id = ?")
      .bind(input.groupId).all<{name: string; sort_order: number}>();
    const existing = registered.results ?? [];
    let order = existing.reduce((last, member) => Math.max(last, member.sort_order), -1);
    for (const name of input.newNames) {
      if (existing.some((member) => member.name === name)) throw new Error(`「${name}」は既に登録されています`);
      const memberId = newMemberId();
      statements.push(db.prepare(
        "INSERT INTO group_members (id, group_id, name, sort_order, active, created_at, balance_pt, wallet_seeded) VALUES (?, ?, ?, ?, 1, ?, 0, 1)"
      ).bind(memberId, input.groupId, name, ++order, Date.now()));
      members.push({ id: memberId, name, sort_order: order, balance_pt: 0 });
    }
  }
  members.forEach((member, i) => {
    statements.push(
      db
        .prepare(
          "INSERT INTO race_members (id, race_id, name, sort_order, group_member_id, carry_pt, purchase_mode) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(newMemberId(), id, String(member.name), i, String(member.id), Number(member.balance_pt ?? 0), input.autoRules === null ? "manual" : "auto"),
    );
  });
  await db.batch(statements);
  return id;
}

export type RaceBundle = {
  race: RaceDetail;
  members: Member[];
  picks: Pick[];
  tickets: Ticket[];
  scores: RaceScore[];
};

export async function getRace(groupId: string, raceId: string): Promise<RaceBundle | null> {
  const db = await getD1();
  const raw = await db
    .prepare(
      `SELECT id, group_id, race_date, title, venue, race_number, distance, start_at, start_at_ms,
              max_bet_pt, pt_step, horses_json, results_json, gains_json, archived,
              settled_at, created_at, auto_rules_json
       FROM races WHERE id = ? AND group_id = ?`,
    )
    .bind(raceId, groupId)
    .first();
  if (!raw) return null;
  const r = raw as Record<string, unknown>;
  const race: RaceDetail = {
    id: String(r.id),
    groupId: String(r.group_id),
    raceDate: String(r.race_date ?? ""),
    title: String(r.title),
    venue: String(r.venue ?? ""),
    raceNumber: String(r.race_number ?? ""),
    distance: String(r.distance ?? ""),
    startAt: String(r.start_at ?? ""),
    startAtMs: r.start_at_ms === null || r.start_at_ms === undefined ? null : Number(r.start_at_ms),
    grantPt: Number(r.max_bet_pt ?? 5000),
    ptStep: Number(r.pt_step ?? 100),
    autoRules: JSON.parse(String(r.auto_rules_json || JSON.stringify(LEGACY_AUTO_RULES))),
    horses: JSON.parse(String(r.horses_json)) as Horse[],
    results: r.results_json ? (JSON.parse(String(r.results_json)) as Results) : null,
    gains: r.gains_json ? (JSON.parse(String(r.gains_json)) as Gains) : null,
    archived: Number(r.archived) === 1,
    settledAt: r.settled_at === null || r.settled_at === undefined ? null : Number(r.settled_at),
    createdAt: Number(r.created_at),
  };

  const [membersRes, picksRes, ticketsRes, scoresRes] = await db.batch([
    db
      .prepare(
        `SELECT COALESCE(m.group_member_id,m.id) AS id, m.name, m.sort_order, COALESCE(m.carry_pt,0) AS carry_pt,
                m.auto_budget_pt, (${PURCHASE_MODE_SQL}) AS purchase_mode,
                (${TOTAL_BUDGET_SQL}) AS purchase_limit_pt
         ${MATCHED_RACE_MEMBER} ${GROUP_MEMBER_FOR_ALLOCATION}
         WHERE m.race_id=? ORDER BY m.sort_order`,
      )
      .bind(raceId),
    db.prepare("SELECT member_id, marks_json, comment FROM picks WHERE race_id = ?").bind(raceId),
    db
      .prepare(
        `SELECT id, group_member_id, ticket_type, combo, bet_pt, batch_id, created_at
         FROM tickets WHERE race_id = ? ORDER BY created_at, rowid`,
      )
      .bind(raceId),
    db
      .prepare(
        `SELECT race_id, group_member_id, ticket_count, hit_count, COALESCE(carry_pt, 0) AS carry_pt,
                grant_pt, bet_pt, gain_pt, total_pt, settled_at
         FROM race_scores WHERE race_id = ?`,
      )
      .bind(raceId),
  ]);

  const tickets = (ticketsRes.results ?? []).map((t) => toTicket(t as Record<string, unknown>));
  const scores = (scoresRes.results ?? []).map((s) => toRaceScore(s as Record<string, unknown>));

  const usedByMember = new Map<string, number>();
  for (const ticket of tickets) {
    usedByMember.set(ticket.memberId, (usedByMember.get(ticket.memberId) ?? 0) + ticket.betPt);
  }
  const members: Member[] = (membersRes.results ?? []).map((m) => {
    const row = m as { id: string; name: string; sort_order: number; carry_pt: number; auto_budget_pt: number | null; purchase_mode: PurchaseMode; purchase_limit_pt: number };
    const id = String(row.id);
    const carryPt = Number(row.carry_pt ?? 0);
    const purchaseLimitPt = Number(row.purchase_limit_pt);
    return {
      id,
      name: String(row.name),
      sortOrder: Number(row.sort_order),
      carryPt,
      autoBudgetPt: row.auto_budget_pt,
      purchaseLimitPt,
      purchaseMode: row.purchase_mode,
      remainingPt: Math.max(0, purchaseLimitPt - (usedByMember.get(id) ?? 0)),
    };
  });

  const picks: Pick[] = (picksRes.results ?? []).map((p) => {
    const row = p as { member_id: string; marks_json: string; comment: string };
    return {
      memberId: String(row.member_id),
      marks: JSON.parse(String(row.marks_json || "{}")) as Record<string, string>,
      comment: String(row.comment ?? ""),
    };
  });

  return { race, members, picks, tickets, scores };
}

async function assertRaceMember(
  db: D1Database,
  groupId: string,
  raceId: string,
  memberId: string,
): Promise<void> {
  const row = await db
    .prepare(
      `SELECT 1 AS ok FROM race_members m
       JOIN races r ON r.id = m.race_id
       WHERE m.race_id = ? AND r.group_id = ? AND COALESCE(m.group_member_id, m.id) = ?`,
    )
    .bind(raceId, groupId, memberId)
    .first<{ ok: number }>();
  if (!row) throw new Error("このレースのメンバーではありません");
}

async function assertPredictionOpen(db: D1Database, groupId: string, raceId: string): Promise<void> {
  const race = await db.prepare("SELECT archived, settled_at, start_at_ms FROM races WHERE id = ? AND group_id = ?")
    .bind(raceId, groupId).first<{ archived: number; settled_at: number | null; start_at_ms: number | null }>();
  if (!race) throw new Error("レースが見つかりません");
  if (race.archived !== 0 || race.settled_at !== null || !isBeforeDeadline(race.start_at_ms)) {
    throw new PredictionClosedError();
  }
}

export type PurchaseTarget = { groupId: string; raceId: string; memberId: string };

function pickWrite(
  db: D1Database,
  input: PurchaseTarget & { marks?: Record<string, string>; comment?: string },
  guard = "1",
  guardArgs: string[] = [],
) {
  const marks = input.marks === undefined ? null : JSON.stringify(input.marks);
  const comment = input.comment ?? null;
  return db.prepare(
    `INSERT INTO picks (race_id, member_id, marks_json, comment, updated_at)
     SELECT ?, ?, COALESCE(?, '{}'), COALESCE(?, ''), ? WHERE ${guard}
     ON CONFLICT(race_id, member_id) DO UPDATE SET
       marks_json = COALESCE(?, picks.marks_json),
       comment = COALESCE(?, picks.comment),
       updated_at = excluded.updated_at`,
  ).bind(input.raceId, input.memberId, marks, comment, Date.now(), ...guardArgs, marks, comment);
}

// Compare the marks used to calculate this write. A comment-only insert and
// no row have equivalent empty marks, and an edit never writes back a comment.
const MARKS_UNCHANGED_SQL = `COALESCE((SELECT marks_json FROM picks WHERE race_id=? AND member_id=?), '{}') = ?`;

type AllocationSnapshotRow = {
  archived: number;
  settled_at: number | null;
  start_at_ms: number | null;
  horses_json: string;
  auto_rules_json: string | null;
  grant_pt: number;
  pt_step: number;
  marks_json: string | null;
  auto_budget_pt: number | null;
  purchase_mode: PurchaseMode;
  purchase_limit_pt: number;
};

async function allocationSnapshot(db: D1Database, target: PurchaseTarget) {
  const row = await db.prepare(
    `SELECT r.archived, r.settled_at, r.start_at_ms, r.horses_json, r.auto_rules_json,
            COALESCE(r.max_bet_pt,5000) AS grant_pt, COALESCE(r.pt_step,100) AS pt_step,
            p.marks_json, m.auto_budget_pt, (${PURCHASE_MODE_SQL}) AS purchase_mode,
            (${TOTAL_BUDGET_SQL}) AS purchase_limit_pt
     ${MATCHED_RACE_MEMBER} ${GROUP_MEMBER_FOR_ALLOCATION}
     LEFT JOIN picks p ON p.race_id=r.id AND p.member_id=COALESCE(m.group_member_id,m.id)
     WHERE ${RACE_MEMBER_FILTER}`,
  ).bind(target.raceId, target.groupId, target.memberId).first<AllocationSnapshotRow>();
  if (!row) throw new Error("このレースの参加者ではありません。");
  if (row.archived !== 0 || row.settled_at !== null || !isBeforeDeadline(row.start_at_ms)) {
    throw new PredictionClosedError();
  }
  return {
    horses: JSON.parse(row.horses_json) as Horse[],
    rules: JSON.parse(row.auto_rules_json || JSON.stringify(LEGACY_AUTO_RULES)) as RaceDetail["autoRules"],
    grantPt: row.grant_pt,
    step: row.pt_step,
    marksJson: row.marks_json ?? "{}",
    preference: row.auto_budget_pt,
    mode: row.purchase_mode,
    limitPt: row.purchase_limit_pt,
  };
}

// Claim the write and replace tickets in one transaction, only if the marks,
// purchase mode and budget still permit it. A lost claim leaves both unchanged.
async function writeAutoAllocation(
  db: D1Database, target: PurchaseTarget, snapshot: Awaited<ReturnType<typeof allocationSnapshot>>,
  marks: Record<string, string>, preference: number | null, updateMarks: boolean,
) {
  const { groupId, raceId, memberId } = target;
  if (snapshot.rules === null || snapshot.mode !== "auto") {
    throw new AutoBudgetError("このレースでは自動配分を利用できません。");
  }
  const budget = automaticBudget(preference, snapshot.grantPt, snapshot.limitPt, snapshot.step);
  const tickets = autoTickets(snapshot.horses, marks, budget, snapshot.rules, snapshot.step);
  const nonce = crypto.randomUUID();
  const key = [raceId, groupId, memberId];
  const claim = db.prepare(
    `UPDATE race_members SET auto_budget_pt=?, auto_write_token=? WHERE id IN (
      SELECT m.id ${MATCHED_RACE_MEMBER} ${GROUP_MEMBER_FOR_ALLOCATION}
      WHERE ${RACE_MEMBER_FILTER} AND (${PURCHASE_MODE_SQL})='auto' AND m.auto_budget_pt IS ?
        AND ? <= (${TOTAL_BUDGET_SQL}) AND ${MARKS_UNCHANGED_SQL}
    )`,
  ).bind(preference, nonce, ...key, snapshot.preference, budget, raceId, memberId, snapshot.marksJson);
  const guard = `EXISTS (SELECT 1 ${MATCHED_RACE_MEMBER} WHERE ${RACE_MEMBER_FILTER} AND m.auto_write_token=?)`;
  const boundGuard = [...key, nonce];
  const statements = [claim];
  if (updateMarks) statements.push(pickWrite(db, { ...target, marks }, guard, boundGuard));
  statements.push(db.prepare(`DELETE FROM tickets WHERE race_id=? AND group_member_id=?
    AND batch_id GLOB 'auto-*' AND ${guard}`).bind(raceId, memberId, ...boundGuard));
  for (const ticket of tickets) {
    statements.push(db.prepare(`INSERT INTO tickets (id,race_id,group_member_id,ticket_type,combo,bet_pt,batch_id,created_at)
      SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`).bind(newTicketId(), raceId, memberId,
      ticket.ticketType, ticket.combo, ticket.betPt, "auto-" + ticket.ticketType, Date.now(), ...boundGuard));
  }
  const [result] = await db.batch(statements);
  if (!result.meta.changes) throw new PredictionConflictError();
}

export async function updatePredictionMark(target: PurchaseTarget, horseNum: number, mark: string): Promise<void> {
  const db = await getD1();
  const snapshot = await allocationSnapshot(db, target);
  if (!snapshot.horses.some((horse) => horse.num === horseNum) ||
      (mark !== "" && !MARKS.some((valid) => valid === mark))) {
    throw new Error("印または馬番が不正です");
  }
  const marks = applyMark(JSON.parse(snapshot.marksJson), horseNum, mark);
  if (snapshot.mode === "manual") {
    const { raceId, groupId, memberId } = target;
    const result = await pickWrite(db, { ...target, marks },
      `${effectiveModeExists("manual")} AND ${MARKS_UNCHANGED_SQL}`,
      [raceId, groupId, memberId, raceId, memberId, snapshot.marksJson]).run();
    if (!result.meta.changes) throw new PredictionConflictError();
    return;
  }
  await writeAutoAllocation(db, target, snapshot, marks, snapshot.preference, true);
}

export async function savePredictionComment(target: PurchaseTarget, comment: string): Promise<void> {
  const db = await purchaseDb(target);
  await pickWrite(db, { ...target, comment }).run();
}

export async function setAutoPurchaseBudget(target: PurchaseTarget, value: string): Promise<void> {
  const db = await getD1();
  const snapshot = await allocationSnapshot(db, target);
  await writeAutoAllocation(db, target, snapshot, JSON.parse(snapshot.marksJson),
    parseAutoBudget(value, snapshot.step), false);
}

async function purchaseDb(target: PurchaseTarget): Promise<D1Database> {
  const db = await getD1();
  await assertPredictionOpen(db, target.groupId, target.raceId);
  await assertRaceMember(db, target.groupId, target.raceId, target.memberId);
  return db;
}

export async function switchToManualPurchase(target: PurchaseTarget): Promise<void> {
  const db = await purchaseDb(target);
  // One way, for this participant in this race only. The registered tickets
  // stay in place and automatic regeneration stops in the same transaction.
  await db.prepare(`UPDATE race_members SET purchase_mode='manual' WHERE id IN (
    SELECT m.id ${MATCHED_RACE_MEMBER} WHERE ${RACE_MEMBER_FILTER} AND (${PURCHASE_MODE_SQL})='auto'
  )`).bind(target.raceId, target.groupId, target.memberId).run();
}

export async function addManualTickets(target: PurchaseTarget, ticketType: unknown, combos: unknown, ptPerTicket: unknown): Promise<void> {
  const db = await getD1();
  const { groupId, raceId, memberId } = target;
  const snapshot = await allocationSnapshot(db, target);
  const batch = parseManualTickets(ticketType, combos, ptPerTicket, snapshot.horses, snapshot.step);
  const payload = JSON.stringify(batch.combos.map(combo => ({ combo, id: newTicketId() })));
  // One INSERT is atomic: a duplicate or insufficient budget never adds only
  // some of the displayed selection, even if another tab saves concurrently.
  const result = await db.prepare(`INSERT INTO tickets
    (id,race_id,group_member_id,ticket_type,combo,bet_pt,batch_id,created_at)
    SELECT json_extract(entry.value,'$.id'),eligible.race_id,?,?,
           json_extract(entry.value,'$.combo'),?,?,?
    FROM (
      SELECT r.id AS race_id
      ${MATCHED_RACE_MEMBER} ${GROUP_MEMBER_FOR_ALLOCATION}
      WHERE ${RACE_MEMBER_FILTER} AND (${PURCHASE_MODE_SQL})='manual'
        AND ? <= (${REMAINING_MANUAL_SQL})
        AND NOT EXISTS (
          SELECT 1 FROM tickets existing JOIN json_each(?) selected
          WHERE existing.race_id=r.id AND existing.group_member_id=? AND existing.ticket_type=?
            AND existing.combo=json_extract(selected.value,'$.combo')
        )
      LIMIT 1
    ) eligible CROSS JOIN json_each(?) entry`)
    .bind(memberId,batch.type,batch.amount,`manual-${newTicketId()}`,Date.now(),
      raceId,groupId,memberId,batch.total,payload,memberId,batch.type,payload).run();
  if (!result.meta.changes) throw new Error("追加できません。手動モード・重複した買い目・残りPTを確認してください。");
}

export async function removeManualTicket(target: PurchaseTarget, ticketId: string): Promise<void> {
  const db = await purchaseDb(target);
  const { groupId, raceId, memberId } = target;
  const [result] = await db.batch([
    db.prepare(`DELETE FROM tickets WHERE id=? AND race_id=? AND group_member_id=?
      AND ${effectiveModeExists("manual")}`).bind(ticketId,raceId,memberId,raceId,groupId,memberId),
    // A legacy manual member keeps that mode even after removing their last ticket.
    db.prepare(`UPDATE race_members SET purchase_mode='manual' WHERE purchase_mode IS NULL
      AND id IN (SELECT m.id ${MATCHED_RACE_MEMBER} WHERE ${RACE_MEMBER_FILTER}) AND changes()>0`)
      .bind(raceId,groupId,memberId),
  ]);
  if (!result.meta.changes) throw new Error("対象の買い目が見つからないか、手動モードではありません。");
}

/** 結果を確定し、レース別スコアを書き込んでアーカイブにする。1回だけ実行できる。 */
export async function settleRace(
  groupId: string,
  raceId: string,
  csv: string,
): Promise<void> {
  const db = await getD1();
  const bundle = await getRace(groupId, raceId);
  if (!bundle) throw new Error("レースが見つかりません");
  if (bundle.race.settledAt !== null || bundle.race.archived) {
    throw new Error(ALREADY_SETTLED);
  }
  const now = Date.now();
  if (!canRegisterResult(bundle.race.startAtMs, now)) {
    throw new Error("発走予定時刻以降に結果を登録できます。");
  }

  const { gains, results } = parseResultCsv(csv, bundle.race.horses.map((horse) => horse.num));
  const scores = buildScores(bundle.members, bundle.tickets, gains, bundle.race.grantPt);
  if (scores.some((score) => ![score.totalPt, score.gainPt, score.grantPt - score.betPt + score.gainPt].every(Number.isSafeInteger))) {
    throw new Error("集計できるポイントの上限を超えています。");
  }
  await commitSettlement(db, { groupId, raceId, gains, results, scores, now });
}

export type MemberHistoryRow = {
  raceId: string;
  title: string;
  venue: string;
  raceNumber: string;
  raceDate: string;
  settledAt: number;
  ticketCount: number;
  hitCount: number;
  carryPt: number;
  grantPt: number;
  betPt: number;
  gainPt: number;
  totalPt: number;
  holdingsPt: number;
};

export type TicketTypeRow = {
  ticketType: TicketType;
  ticketCount: number;
  hitCount: number;
  betPt: number;
  gainPt: number;
  totalPt: number;
};

export type MemberDetail = {
  member: GroupMember;
  history: MemberHistoryRow[];
  byType: TicketTypeRow[];
  total: MemberTotal;
};

export async function getMemberDetail(
  groupId: string,
  memberId: string,
): Promise<MemberDetail | null> {
  const db = await getD1();
  const raw = await db
    .prepare(
      "SELECT id, name, sort_order, active, balance_pt FROM group_members WHERE id = ? AND group_id = ?",
    )
    .bind(memberId, groupId)
    .first();
  if (!raw) return null;
  const member = toGroupMember(raw as Record<string, unknown>);

  const [historyRes, ticketsRes] = await db.batch([
    db
      .prepare(
        `SELECT r.id, r.title, r.venue, r.race_number, r.race_date,
                rs.ticket_count, rs.hit_count, COALESCE(rs.carry_pt, 0) AS carry_pt,
                rs.grant_pt, rs.bet_pt, rs.gain_pt, rs.total_pt, rs.settled_at
         FROM race_scores rs
         JOIN races r ON r.id = rs.race_id
         WHERE r.group_id = ? AND rs.group_member_id = ?
         ORDER BY rs.settled_at ASC`,
      )
      .bind(groupId, memberId),
    db
      .prepare(
        `SELECT t.ticket_type, t.combo, t.bet_pt, r.gains_json
         FROM tickets t
         JOIN races r ON r.id = t.race_id
         WHERE r.group_id = ? AND t.group_member_id = ? AND r.settled_at IS NOT NULL`,
      )
      .bind(groupId, memberId),
  ]);

  const historyRows = (historyRes.results ?? []).map((row) => {
    const r = row as Record<string, unknown>;
    return {
      raceId: String(r.id),
      title: String(r.title),
      venue: String(r.venue ?? ""),
      raceNumber: String(r.race_number ?? ""),
      raceDate: String(r.race_date ?? ""),
      settledAt: Number(r.settled_at),
      ticketCount: Number(r.ticket_count),
      hitCount: Number(r.hit_count),
      carryPt: Number(r.carry_pt ?? 0),
      grantPt: Number(r.grant_pt ?? 0),
      betPt: Number(r.bet_pt),
      gainPt: Number(r.gain_pt),
      totalPt: Number(r.total_pt),
    };
  });
  const holdings = holdingsSeries(
    historyRows.map((row) => ({ id: row.raceId })),
    new Map(historyRows.map((row) => [row.raceId, row.totalPt])),
    new Map(historyRows.map((row) => [row.raceId, row.carryPt])),
  );
  const history: MemberHistoryRow[] = historyRows.map((row, index) => ({
    ...row,
    holdingsPt: holdings[index + 1] ?? row.totalPt,
  }));

  const byTypeMap = new Map<TicketType, TicketTypeRow>();
  for (const row of ticketsRes.results ?? []) {
    const r = row as { ticket_type: string; combo: string; bet_pt: number; gains_json: string | null };
    const type = String(r.ticket_type) as TicketType;
    if (!isTicketType(type)) continue;
    const gains = r.gains_json ? (JSON.parse(String(r.gains_json)) as Gains) : null;
    const betPt = Number(r.bet_pt);
    const gain = gains ? gainForTicket(gains, type, String(r.combo), betPt) : 0;
    const entry = byTypeMap.get(type) ?? {
      ticketType: type,
      ticketCount: 0,
      hitCount: 0,
      betPt: 0,
      gainPt: 0,
      totalPt: 0,
    };
    entry.ticketCount += 1;
    entry.betPt += betPt;
    entry.gainPt += gain;
    if (gain > 0) entry.hitCount += 1;
    entry.totalPt = entry.gainPt - entry.betPt;
    byTypeMap.set(type, entry);
  }

  const total: MemberTotal = {
    member,
    races: history.length,
    hitRaces: history.filter((row) => row.hitCount > 0).length,
    ticketCount: history.reduce((sum, row) => sum + row.ticketCount, 0),
    hitCount: history.reduce((sum, row) => sum + row.hitCount, 0),
    grantPt: history.reduce((sum, row) => sum + row.grantPt, 0),
    betPt: history.reduce((sum, row) => sum + row.betPt, 0),
    gainPt: history.reduce((sum, row) => sum + row.gainPt, 0),
    balancePt: member.balancePt,
    bestGainPt: history.reduce((best, row) => Math.max(best, row.gainPt), 0),
  };

  const byType = [...byTypeMap.values()].sort((a, b) => b.totalPt - a.totalPt);

  return { member, history, byType, total };
}

export type ScoreboardSeries = {
  member: GroupMember;
  points: number[];
};

export type Scoreboard = {
  labels: string[];
  series: ScoreboardSeries[];
  totals: MemberTotal[];
};

export async function getScoreboard(groupId: string): Promise<Scoreboard | null> {
  const db = await getD1();
  const bundle = await getGroup(groupId);
  if (!bundle) return null;

  const settledRes = await db
    .prepare(
      `SELECT id, title, venue, race_number, race_date, settled_at
       FROM races WHERE group_id = ? AND settled_at IS NOT NULL ORDER BY settled_at ASC`,
    )
    .bind(groupId)
    .all();
  const races = (settledRes.results ?? []).map((row) => {
    const r = row as Record<string, unknown>;
    return {
      id: String(r.id),
      label: `${String(r.venue ?? "")}${String(r.race_number ?? "")} ${String(r.title)}`.trim(),
      raceDate: String(r.race_date ?? ""),
    };
  });

  if (races.length === 0) {
    return { labels: [], series: [], totals: bundle.totals };
  }

  const scoresRes = await db
    .prepare(
      `SELECT rs.race_id, rs.group_member_id, rs.total_pt, COALESCE(rs.carry_pt, 0) AS carry_pt
       FROM race_scores rs
       JOIN races r ON r.id = rs.race_id
       WHERE r.group_id = ?`,
    )
    .bind(groupId)
    .all();
  const byRace = new Map<string, Map<string, number>>();
  const carryByRace = new Map<string, Map<string, number>>();
  for (const row of scoresRes.results ?? []) {
    const r = row as { race_id: string; group_member_id: string; total_pt: number; carry_pt: number };
    const raceId = String(r.race_id);
    const memberId = String(r.group_member_id);
    const totals = byRace.get(raceId) ?? new Map<string, number>();
    totals.set(memberId, Number(r.total_pt));
    byRace.set(raceId, totals);
    const carries = carryByRace.get(raceId) ?? new Map<string, number>();
    carries.set(memberId, Number(r.carry_pt ?? 0));
    carryByRace.set(raceId, carries);
  }

  const series: ScoreboardSeries[] = bundle.members.map((member) => {
    const totalByRace = new Map<string, number>();
    const memberCarry = new Map<string, number>();
    for (const race of races) {
      const total = byRace.get(race.id)?.get(member.id);
      if (total !== undefined) totalByRace.set(race.id, total);
      const carry = carryByRace.get(race.id)?.get(member.id);
      if (carry !== undefined) memberCarry.set(race.id, carry);
    }
    return { member, points: holdingsSeries(races, totalByRace, memberCarry) };
  });

  return {
    labels: ["", ...races.map((race) => race.raceDate)],
    series,
    totals: bundle.totals,
  };
}

/** グループトップで「自分の合計PT」を出すための、レースID→合計PT の対応。 */
export async function getMemberRaceScores(
  groupId: string,
  memberId: string,
): Promise<Map<string, number>> {
  const db = await getD1();
  const res = await db
    .prepare(
      `SELECT rs.race_id, rs.total_pt
       FROM race_scores rs
       JOIN races r ON r.id = rs.race_id
       WHERE r.group_id = ? AND rs.group_member_id = ?`,
    )
    .bind(groupId, memberId)
    .all();
  const map = new Map<string, number>();
  for (const row of res.results ?? []) {
    const r = row as { race_id: string; total_pt: number };
    map.set(String(r.race_id), Number(r.total_pt));
  }
  return map;
}
