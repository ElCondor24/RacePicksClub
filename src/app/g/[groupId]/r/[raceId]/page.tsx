import { requireGroupPage } from "@/lib/group-access";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeadlineBadge } from "@/components/deadline-badge";
import { MemberPicker } from "@/components/member-picker";
import { RaceBoard } from "@/components/race-board";
import { RaceTabs } from "@/components/race-tabs";
import { TicketList } from "@/components/ticket-list";
import { getRace } from "@/lib/db";
import { setMarkAction, saveCommentAction } from "@/lib/actions";
import { canRegisterResult, isBeforeDeadline } from "@/lib/deadline";
import { raceHeadline } from "@/lib/format";
import { getSelectedMemberId } from "@/lib/session";
import { TICKET_SPECS, formatCombo, formatPt, ticketLabel } from "@/lib/tickets";
import type { Member, RaceDetail, RaceScore, Ticket } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function RacePage({
  params,
}: {
  params: Promise<{ groupId: string; raceId: string }>;
}) {
  const { groupId, raceId } = await params;
  const access = await requireGroupPage(groupId);
  const bundle = await getRace(groupId, raceId);
  if (!bundle) notFound();
  const { race, members, picks, tickets, scores } = bundle;
  const selectedMemberId = access.mode === "login_required" ? access.memberId : await getSelectedMemberId(groupId);
  const isMember = members.some((m) => m.id === selectedMemberId);
  const open = isBeforeDeadline(race.startAtMs) && !race.archived && race.settledAt === null;

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <Link href={`/g/${groupId}`} className="text-sm text-[#9a948a]">
        ← トップ
      </Link>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold sm:text-3xl">{raceHeadline(race)}</h1>
        {race.settledAt !== null ? (
          <span className="border border-[#444] px-2 py-0.5 text-xs text-[#9a948a]">
            確定済み・編集不可
          </span>
        ) : (
          <DeadlineBadge startAtMs={race.startAtMs} withTime />
        )}
      </div>

      {race.settledAt === null && access.mode === "legacy_link" ? (
        <div className="mt-6">
          <MemberPicker
            groupId={groupId}
            members={members}
            selectedMemberId={selectedMemberId}
            note={
              isMember ? undefined : "このレースの参加メンバーではないため、入力できません。"
            }
          />
        </div>
      ) : null}

      <div className="mt-6">
        <RaceTabs
          tabs={[
            {
              key: "marks",
              label: "印・コメント",
              content: (
                <RaceBoard
                  groupId={groupId}
                  race={race}
                  members={members}
                  picks={picks}
                  selectedMemberId={isMember ? selectedMemberId : null}
                  openAtRender={open}
                  markAction={setMarkAction}
                  commentAction={saveCommentAction}
                />
              ),
            },
            {
              key: "tickets",
              label: `予想 ${new Set(tickets.map((t) => t.memberId)).size}/${members.length}`,
              content: (
                <div className="space-y-6">
                  <MyTicketStatus
                    groupId={groupId}
                    race={race}
                    members={members}
                    tickets={tickets}
                    selectedMemberId={isMember ? selectedMemberId : null}
                    open={open}
                  />
                  <TicketList
                    groupId={groupId}
                    race={race}
                    members={members}
                    tickets={tickets}
                    scores={scores}
                    selectedMemberId={selectedMemberId}
                  />
                </div>
              ),
            },
            {
              key: "result",
              label: "結果",
              content: (
                <ResultTab
                  canManage={access.isAdmin}
                  groupId={groupId}
                  race={race}
                  members={members}
                  scores={scores}
                />
              ),
            },
          ]}
        />
      </div>
    </main>
  );
}

function MyTicketStatus({
  groupId,
  race,
  members,
  tickets,
  selectedMemberId,
  open,
}: {
  groupId: string;
  race: RaceDetail;
  members: Member[];
  tickets: Ticket[];
  selectedMemberId: string | null;
  open: boolean;
}) {
  const me = members.find((m) => m.id === selectedMemberId) ?? null;

  if (race.settledAt !== null) {
    return (
      <p className="border border-[#333] bg-[#1c1c1c] p-4 text-sm text-[#9a948a]">
        このレースは確定済みです。的中した予想に色が付いています。
      </p>
    );
  }

  if (!me) {
    return (
      <p className="border border-dashed border-[#333] p-4 text-sm text-[#9a948a]">
        上の「入力する人」で自分を選ぶと、予想できるようになります。
      </p>
    );
  }

  const mine = tickets.filter((t) => t.memberId === me.id);
  const usedBetPt = mine.reduce((sum, t) => sum + t.betPt, 0);

  return (
    <section className="border border-[#9b1c2c] bg-[#1c1c1c] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          <p className="text-xs tracking-[0.16em] text-[#6d675e]">あなた（{me.name}）</p>
          <p className="mt-1 tabular-nums">
            予想 <strong>{mine.length}</strong> 点　 持ち越し {formatPt(me.carryPt)}PT + 付与{" "}
            {formatPt(race.grantPt)}PT − 予想 {formatPt(usedBetPt)}PT = 残り{" "}
            <strong className="text-[#c9a227]">{formatPt(me.remainingPt)}PT</strong>
          </p>
        </div>
        {open ? (
          <Link
            href={`/g/${groupId}/r/${race.id}/predict`}
            className="bg-[#9b1c2c] px-4 py-2 text-sm text-[#f2eee6]"
          >
            {me.purchaseMode === "manual" ? "手動で買い目を指定 →" : "買い目・方式を確認 →"}
          </Link>
        ) : (
          <span className="border border-[#444] px-3 py-2 text-xs text-[#9a948a]">
            {race.startAtMs === null ? "発走時刻が未設定です" : "締切済み"}
          </span>
        )}
      </div>
      <p className="mt-2 text-xs text-[#6d675e]">
        {me.purchaseMode === "manual"
          ? "手動では印の変更だけでは買い目は変わりません。"
          : "初期値は付与PTです。持ち越しを使う場合は「買い目・方式を確認」で投入PTを指定できます。"}
      </p>
    </section>
  );
}

/** 結果CSVで登録した取得PT表。確定後はアーカイブでもここで確認できる。 */
function GainsTable({ race }: { race: RaceDetail }) {
  const gains = race.gains;
  if (!gains) return null;
  const base = gains.base || 100;
  const rows = TICKET_SPECS.flatMap((spec) =>
    Object.entries(gains.gains[spec.type] ?? {}).map(([combo, value]) => ({
      type: spec.type,
      combo,
      value,
    })),
  );
  if (rows.length === 0) return null;

  return (
    <div className="overflow-x-auto border border-[#333] bg-[#1c1c1c]">
      <h2 className="border-b border-[#333] px-3 py-2 text-xs tracking-[0.16em] text-[#6d675e]">
        登録した取得PT（{base}PTあたり）
      </h2>
      <table className="w-full min-w-[420px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-[#333] text-left text-xs text-[#9a948a]">
            <th className="px-3 py-2 font-medium">券種</th>
            <th className="px-3 py-2 font-medium">組み合わせ</th>
            <th className="px-3 py-2 text-right font-medium">取得PT</th>
            <th className="px-3 py-2 text-right font-medium">倍率</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.type}:${row.combo}`} className="border-b border-[#2a2a2a] last:border-0">
              <td className="px-3 py-1.5 text-[#c8c2b8]">{ticketLabel(row.type)}</td>
              <td className="px-3 py-1.5 tabular-nums">{formatCombo(row.type, row.combo)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums text-[#c9a227]">
                {formatPt(row.value)}
              </td>
              <td className="px-3 py-1.5 text-right tabular-nums text-[#9a948a]">
                {(row.value / base).toFixed(1)}倍
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ResultTab({
  canManage,
  groupId,
  race,
  members,
  scores,
}: {
  canManage: boolean;
  groupId: string;
  race: RaceDetail;
  members: Member[];
  scores: RaceScore[];
}) {
  if (race.settledAt === null && !race.archived) {
    return (
      <section className="border border-[#333] bg-[#1c1c1c] p-4">
        <h2 className="text-sm tracking-wide text-[#9a948a]">結果</h2>
        {!canManage ? <p className="mt-2 text-sm">結果の登録は管理者が行います。</p> : !canRegisterResult(race.startAtMs) ? (
          <p className="mt-2 text-sm text-[#9a948a]">
            {race.startAtMs === null ? "発走時刻が未設定のレースは確定できません。" : "発走予定時刻以降に結果CSVを登録できます。"}
          </p>
        ) : (
          <div className="mt-3">
            <p className="text-sm text-[#9a948a]">
              結果CSVを登録すると、全員の取得PTと合計PTが確定してアーカイブになります。
            </p>
            <Link
              href={`/g/${groupId}/r/${race.id}/result`}
              className="mt-3 inline-block bg-[#9b1c2c] px-4 py-2 text-sm text-[#f2eee6]"
            >
              結果を登録する →
            </Link>
          </div>
        )}
      </section>
    );
  }

  const nameById = new Map(members.map((m) => [m.id, m.name]));
  const ordered = [...scores].sort((a, b) => b.totalPt - a.totalPt);

  return (
    <section className="space-y-4">
      {race.results ? (
        <div className="border border-[#333] bg-[#1c1c1c] p-4 text-sm">
          <h2 className="mb-2 text-xs tracking-[0.16em] text-[#6d675e]">着順</h2>
          <p className="tabular-nums">
            1着 <strong className="text-[#c9a227]">{race.results.first}</strong>　2着{" "}
            <strong>{race.results.second}</strong>　3着 <strong>{race.results.third}</strong>
          </p>
        </div>
      ) : null}

      <GainsTable race={race} />

      <div className="overflow-x-auto border border-[#333] bg-[#1c1c1c]">
        <h2 className="border-b border-[#333] px-3 py-2 text-xs tracking-[0.16em] text-[#6d675e]">
          このレースのスコア
        </h2>
        <table className="w-full min-w-[600px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-[#333] text-left text-xs text-[#9a948a]">
              <th className="px-3 py-2 font-medium">メンバー</th>
              <th className="px-3 py-2 text-right font-medium">点</th>
              <th className="px-3 py-2 text-right font-medium">的中</th>
              <th className="px-3 py-2 text-right font-medium">持ち越し</th>
              <th className="px-3 py-2 text-right font-medium">付与PT</th>
              <th className="px-3 py-2 text-right font-medium">予想PT</th>
              <th className="px-3 py-2 text-right font-medium">取得PT</th>
              <th className="px-3 py-2 text-right font-medium">合計PT</th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((score) => (
              <tr key={score.memberId} className="border-b border-[#2a2a2a] last:border-0">
                <td className="px-3 py-2">
                  <Link
                    href={`/g/${groupId}/m/${score.memberId}`}
                    className="underline-offset-2 hover:underline"
                  >
                    {nameById.get(score.memberId) ?? "—"}
                  </Link>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{score.ticketCount}</td>
                <td className="px-3 py-2 text-right tabular-nums">{score.hitCount}</td>
                <td className="px-3 py-2 text-right tabular-nums text-[#9a948a]">
                  {formatPt(score.carryPt)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-[#9a948a]">
                  {formatPt(score.grantPt)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-[#9a948a]">
                  −{formatPt(score.betPt)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">+{formatPt(score.gainPt)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                  {formatPt(score.totalPt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-[#6d675e]">
        合計PT = 持ち越しPT + 付与PT − 予想PT + 取得PT。使わなかった分は所持として次のレースに持ち越せます。
      </p>
    </section>
  );
}
