import { requireGroupPage } from "@/lib/group-access";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LineChart, SERIES_COLORS } from "@/components/line-chart";
import { getScoreboard } from "@/lib/db";
import { formatPt } from "@/lib/tickets";

export const dynamic = "force-dynamic";

function ratio(numerator: number, denominator: number): string {
  if (denominator === 0) return "—";
  return `${Math.round((numerator / denominator) * 100)}%`;
}

export default async function ScorePage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  await requireGroupPage(groupId);
  const board = await getScoreboard(groupId);
  if (!board) notFound();

  const played = board.totals.filter((total) => total.races > 0);
  const series = board.series
    .filter((s) => played.some((total) => total.member.id === s.member.id))
    .map((s, index) => ({
      name: s.member.name,
      points: s.points,
      color: SERIES_COLORS[index % SERIES_COLORS.length],
    }));

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <Link href={`/g/${groupId}`} className="text-sm text-[#9a948a]">
        ← トップ
      </Link>
      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-3xl font-semibold">スコアボード</h1>
        <p className="text-sm text-[#9a948a]">
          確定した {Math.max(0, board.labels.length - 1)} レース
        </p>
      </div>

      <section className="mt-8 border border-[#333] bg-[#1c1c1c] p-4">
        <h2 className="mb-2 text-xs tracking-[0.16em] text-[#6d675e]">所持PTの推移</h2>
        <LineChart series={series} labels={board.labels} />
      </section>

      <section className="mt-6 overflow-x-auto border border-[#333] bg-[#1c1c1c]">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-[#333] text-left text-xs text-[#9a948a]">
              <th className="px-3 py-2 font-medium" />
              <th className="px-3 py-2 font-medium">メンバー</th>
              <th className="px-3 py-2 text-right font-medium">参加R</th>
              <th className="px-3 py-2 text-right font-medium">的中R</th>
              <th className="px-3 py-2 text-right font-medium">付与PT</th>
              <th className="px-3 py-2 text-right font-medium">予想PT</th>
              <th className="px-3 py-2 text-right font-medium">取得PT</th>
              <th className="px-3 py-2 text-right font-medium">所持PT</th>
              <th className="px-3 py-2 text-right font-medium">取得率</th>
              <th className="px-3 py-2 text-right font-medium" title="1レースで得た取得PTの最高値">
                最高取得PT
              </th>
            </tr>
          </thead>
          <tbody>
            {played.map((total, index) => (
              <tr key={total.member.id} className="border-b border-[#2a2a2a] last:border-0">
                <td className="px-3 py-2 text-right">
                  <span
                    className="inline-block h-2.5 w-2.5"
                    style={{ background: SERIES_COLORS[index % SERIES_COLORS.length] }}
                  />
                </td>
                <td className="px-3 py-2">
                  <Link
                    href={`/g/${groupId}/m/${total.member.id}`}
                    className="underline-offset-2 hover:underline"
                  >
                    {total.member.name}
                  </Link>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{total.races}</td>
                <td className="px-3 py-2 text-right tabular-nums">{total.hitRaces}</td>
                <td className="px-3 py-2 text-right tabular-nums text-[#9a948a]">
                  {formatPt(total.grantPt)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-[#9a948a]">
                  −{formatPt(total.betPt)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">+{formatPt(total.gainPt)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums text-[#c9a227]">
                  {formatPt(total.balancePt)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {ratio(total.gainPt, total.betPt)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{formatPt(total.bestGainPt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <p className="mt-3 text-xs text-[#6d675e]">
        所持PT = 直近までの持ち越し。レースごとには 持ち越しPT + 付与PT − 予想PT + 取得PT。
        取得率は 取得PT ÷ 予想PT です。
      </p>

      {played.length === 0 ? (
        <p className="mt-6 text-sm text-[#9a948a]">
          結果を確定したレースがまだありません。レースの「結果」タブから登録してください。
        </p>
      ) : null}
    </main>
  );
}
