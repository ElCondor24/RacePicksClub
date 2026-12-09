import { logoutAction } from "@/lib/login-actions";
import { requireGroupPage } from "@/lib/group-access";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeadlineBadge } from "@/components/deadline-badge";
import { APP_NAME } from "@/lib/brand";
import { getGroup, getMemberRaceScores } from "@/lib/db";
import { raceHeadline } from "@/lib/format";
import { getSelectedMemberId } from "@/lib/session";
import { formatPt } from "@/lib/tickets";
import type { MemberTotal, RaceSummary } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function GroupPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  const access = await requireGroupPage(groupId);
  const group = await getGroup(groupId);
  if (!group) notFound();

  const selectedMemberId = access.mode === "login_required" ? access.memberId : await getSelectedMemberId(groupId);
  const myScores = selectedMemberId
    ? await getMemberRaceScores(groupId, selectedMemberId)
    : new Map<string, number>();
  const myName = group.members.find((m) => m.id === selectedMemberId)?.name ?? null;

  const open = group.races.filter((r) => !r.archived);
  const past = group.races.filter((r) => r.archived);
  const ranked = group.totals.filter((t) => t.races > 0);

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <div>
        <p className="text-xs tracking-[0.25em] text-[#c45c6a]">競馬予想クラブ</p>
        <h1 className="mt-2 text-3xl font-semibold">{APP_NAME}</h1>
        <p className="mt-2 text-sm text-[#9a948a]">このURLをブックマークして共有してください。</p>
      </div>

      <div className="mt-8 flex flex-wrap gap-2">
        {access.isAdmin ? <Link href={`/g/${groupId}/new`} className="bg-[#9b1c2c] px-4 py-2.5 text-sm text-[#f2eee6]">
          レースを作成
        </Link> : null}
        <Link href={`/g/${groupId}/score`} className="border border-[#444] px-4 py-2.5 text-sm">
          スコアボード
        </Link>
        {access.isAdmin ? <Link href={`/g/${groupId}/members`} className="border border-[#444] px-4 py-2.5 text-sm">
          メンバー管理
        </Link> : null}
        {access.mode === "login_required" ? (
          <form action={logoutAction}><button className="border border-[#444] px-4 py-2.5 text-sm" type="submit">ログアウト</button></form>
        ) : null}
      </div>

      {ranked.length > 0 ? (
        <section className="mt-8 border border-[#333] bg-[#1c1c1c] p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm tracking-wide text-[#9a948a]">
              所持PT　全{past.length}R
            </h2>
            <Link href={`/g/${groupId}/score`} className="text-xs text-[#9a948a]">
              すべて見る →
            </Link>
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {ranked.map((total, index) => (
              <RankItem key={total.member.id} rank={index + 1} total={total} groupId={groupId} />
            ))}
          </ul>
        </section>
      ) : null}

      <RaceList
        title="予想中"
        groupId={groupId}
        races={open}
        empty="まだレースがありません。"
        myScores={myScores}
        myName={myName}
      />
      <RaceList
        title="アーカイブ"
        groupId={groupId}
        races={past}
        empty="結果を確定すると、ここに閲覧専用で残ります。"
        archived
        myScores={myScores}
        myName={myName}
      />
    </main>
  );
}

function RankItem({
  rank,
  total,
  groupId,
}: {
  rank: number;
  total: MemberTotal;
  groupId: string;
}) {
  return (
    <li className="flex items-center gap-2">
      <span
        className={`border px-2 text-xs tabular-nums ${
          rank === 1 ? "border-[#c9a227] text-[#c9a227]" : "border-[#444] text-[#9a948a]"
        }`}
      >
        {rank}
      </span>
      <Link href={`/g/${groupId}/m/${total.member.id}`} className="underline-offset-2 hover:underline">
        {total.member.name}
      </Link>
      <strong className="tabular-nums text-[#c9a227]">{formatPt(total.balancePt)}PT</strong>
    </li>
  );
}

function RaceList({
  title,
  groupId,
  races,
  empty,
  archived = false,
  myScores,
  myName,
}: {
  title: string;
  groupId: string;
  races: RaceSummary[];
  empty: string;
  archived?: boolean;
  myScores: Map<string, number>;
  myName: string | null;
}) {
  return (
    <section className="mt-10">
      <h2 className="mb-3 text-sm tracking-wide text-[#9a948a]">{title}</h2>
      {races.length === 0 ? (
        <p className="text-sm text-[#9a948a]">{empty}</p>
      ) : (
        <ul className="divide-y divide-[#333] border border-[#333] bg-[#1c1c1c]">
          {races.map((race) => {
            const mine = myScores.get(race.id);
            return (
              <li key={race.id}>
                <Link href={`/g/${groupId}/r/${race.id}`} className="block px-4 py-3 hover:bg-[#242424]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="font-medium">{raceHeadline(race)}</div>
                    {archived ? (
                      race.topPayoutName !== null && race.topPayoutPt !== null && race.topPayoutPt > 0 ? (
                        <span className="text-sm tabular-nums text-[#c9a227]">
                          最高払戻 {race.topPayoutName} {formatPt(race.topPayoutPt)}PT
                        </span>
                      ) : (
                        <span className="shrink-0 border border-[#444] px-2 py-0.5 text-xs text-[#9a948a]">
                          {race.topPayoutPt === 0 ? "払戻なし" : "閲覧のみ"}
                        </span>
                      )
                    ) : (
                      <DeadlineBadge startAtMs={race.startAtMs} />
                    )}
                  </div>
                  <div className="mt-0.5 text-sm text-[#9a948a]">
                    {race.pickCount > 0 ? `印 ${race.pickCount}人` : "まだ印なし"}
                    {"　"}
                    予想 {race.ticketMemberCount}/{race.memberCount}人
                    {archived && mine !== undefined && myName ? (
                      <>
                        {"　"}
                        <span className="tabular-nums">
                          {myName} {formatPt(mine)}PT
                        </span>
                      </>
                    ) : null}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
