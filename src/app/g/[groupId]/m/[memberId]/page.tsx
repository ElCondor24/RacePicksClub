import { requireGroupPage } from "@/lib/group-access";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LineChart } from "@/components/line-chart";
import { getMemberDetail } from "@/lib/db";
import { formatPt, formatSignedPt, ticketLabel } from "@/lib/tickets";

export const dynamic = "force-dynamic";

function ratio(numerator: number, denominator: number): string {
  if (denominator === 0) return "—";
  return `${Math.round((numerator / denominator) * 100)}%`;
}

function hitRate(hits: number, tickets: number): string {
  if (tickets === 0) return "—";
  return `${((hits / tickets) * 100).toFixed(1)}%`;
}

export default async function MemberPage({
  params,
}: {
  params: Promise<{ groupId: string; memberId: string }>;
}) {
  const { groupId, memberId } = await params;
  await requireGroupPage(groupId);
  const detail = await getMemberDetail(groupId, memberId);
  if (!detail) notFound();
  const { member, history, byType, total } = detail;

  const series = [
    {
      name: member.name,
      points: [0, ...history.map((row) => row.holdingsPt)],
      color: "#c9a227",
    },
  ];
  const bars = history.map((row) => row.totalPt);
  const labels = ["", ...history.map((row) => row.raceDate)];

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <Link href={`/g/${groupId}/score`} className="text-sm text-[#9a948a]">
        ← スコアボード
      </Link>
      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-3xl font-semibold">
          {member.name}
          {member.active ? null : (
            <span className="ml-3 border border-[#444] px-2 py-0.5 align-middle text-xs text-[#9a948a]">
              引退
            </span>
          )}
        </h1>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="border border-[#444] px-2 py-1">
            所持 <strong className="text-[#c9a227]">{formatPt(total.balancePt)}PT</strong>
          </span>
          <span className="border border-[#444] px-2 py-1">
            取得率 {ratio(total.gainPt, total.betPt)}
          </span>
          <span className="border border-[#444] px-2 py-1">
            的中 {total.hitRaces}/{total.races}R
          </span>
          <span className="border border-[#444] px-2 py-1">
            的中率 {hitRate(total.hitCount, total.ticketCount)}（{total.hitCount}/{total.ticketCount}点）
          </span>
        </div>
      </div>

      <section className="mt-8 border border-[#333] bg-[#1c1c1c] p-4">
        <h2 className="mb-2 text-xs tracking-[0.16em] text-[#6d675e]">
          所持PTの推移（線）とレース合計PT（棒）
        </h2>
        <LineChart series={series} labels={labels} bars={bars} />
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <section className="overflow-x-auto border border-[#333] bg-[#1c1c1c]">
          <h2 className="border-b border-[#333] px-3 py-2 text-xs tracking-[0.16em] text-[#6d675e]">
            レース履歴
          </h2>
          <table className="w-full min-w-[600px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#333] text-left text-xs text-[#9a948a]">
                <th className="px-3 py-2 font-medium">日付</th>
                <th className="px-3 py-2 font-medium">レース</th>
                <th className="px-3 py-2 text-right font-medium">点</th>
                <th className="px-3 py-2 text-right font-medium">持ち越し</th>
                <th className="px-3 py-2 text-right font-medium">付与PT</th>
                <th className="px-3 py-2 text-right font-medium">予想PT</th>
                <th className="px-3 py-2 text-right font-medium">取得PT</th>
                <th className="px-3 py-2 text-right font-medium">合計PT</th>
                <th className="px-3 py-2 text-right font-medium">所持</th>
              </tr>
            </thead>
            <tbody>
              {[...history].reverse().map((row) => (
                <tr key={row.raceId} className="border-b border-[#2a2a2a] last:border-0">
                  <td className="px-3 py-2 tabular-nums text-[#9a948a]">{row.raceDate.slice(5)}</td>
                  <td className="px-3 py-2">
                    <Link
                      href={`/g/${groupId}/r/${row.raceId}`}
                      className="underline-offset-2 hover:underline"
                    >
                      {row.title}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.ticketCount}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[#9a948a]">
                    {formatPt(row.carryPt)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-[#9a948a]">
                    {formatPt(row.grantPt)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-[#9a948a]">
                    −{formatPt(row.betPt)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">+{formatPt(row.gainPt)}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {formatPt(row.totalPt)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-[#c9a227]">
                    {formatPt(row.holdingsPt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {history.length === 0 ? (
            <p className="px-3 py-4 text-sm text-[#9a948a]">確定したレースがまだありません。</p>
          ) : null}
        </section>

        <section className="overflow-x-auto border border-[#333] bg-[#1c1c1c]">
          <h2 className="border-b border-[#333] px-3 py-2 text-xs tracking-[0.16em] text-[#6d675e]">
            券種別
          </h2>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#333] text-left text-xs text-[#9a948a]">
                <th className="px-3 py-2 font-medium">券種</th>
                <th className="px-3 py-2 text-right font-medium">点</th>
                <th className="px-3 py-2 text-right font-medium">的中</th>
                <th
                  className="px-3 py-2 text-right font-medium"
                  title="取得PT − 予想PT。付与PTは券種で分けられないので含みません"
                >
                  差引PT
                </th>
              </tr>
            </thead>
            <tbody>
              {byType.map((row) => (
                <tr key={row.ticketType} className="border-b border-[#2a2a2a] last:border-0">
                  <td className="px-3 py-2">{ticketLabel(row.ticketType)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.ticketCount}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.hitCount}</td>
                  <td
                    className={`px-3 py-2 text-right tabular-nums ${
                      row.totalPt > 0 ? "text-[#6aa87a]" : row.totalPt < 0 ? "text-[#d1707c]" : ""
                    }`}
                  >
                    {formatSignedPt(row.totalPt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {byType.length === 0 ? (
            <p className="px-3 py-4 text-sm text-[#9a948a]">まだ集計できる予想がありません。</p>
          ) : null}
        </section>
      </div>

      <p className="mt-4 text-xs text-[#6d675e]">
        合計PT = 持ち越しPT + 付与PT − 予想PT + 取得PT。使わなかった分は所持として次のレースに持ち越せます。
      </p>
    </main>
  );
}
