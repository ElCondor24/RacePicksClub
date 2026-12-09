"use client";

import { useActionState, useMemo, useState } from "react";
import { settleRaceAction } from "@/lib/actions";
import { RESULT_CSV_EXAMPLE, SUPPORTED_TICKET_NAMES, parseResultCsv } from "@/lib/parse-result-csv";
import { buildScores } from "@/lib/score";
import { formatCombo, formatPt, TICKET_SPECS } from "@/lib/tickets";
import type { Member, RaceDetail, Ticket } from "@/lib/types";

export function ResultForm({
  groupId,
  race,
  members,
  tickets,
}: {
  groupId: string;
  race: RaceDetail;
  members: Member[];
  tickets: Ticket[];
}) {
  const [csv, setCsv] = useState("");
  const [state, formAction, pending] = useActionState(
    settleRaceAction.bind(null, groupId, race.id),
    {} as { error?: string },
  );

  const preview = useMemo(() => {
    if (!csv.trim()) return null;
    try {
      const parsed = parseResultCsv(csv, race.horses.map((horse) => horse.num));
      return {
        ok: true as const,
        parsed,
        scores: buildScores(members, tickets, parsed.gains, race.grantPt),
      };
    } catch (error) {
      return {
        ok: false as const,
        message: error instanceof Error ? error.message : "CSVを解析できません",
      };
    }
  }, [csv, members, tickets, race.grantPt, race.horses]);

  return (
    <form action={formAction} className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
      <section className="space-y-3">
        <h2 className="text-sm tracking-wide text-[#9a948a]">結果CSV</h2>
        <label className="block text-sm text-[#9a948a]">
          ファイルを選ぶ
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            disabled={pending}
            className="mt-1 block w-full text-sm"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setCsv(await file.text());
            }}
          />
        </label>
        <textarea
          name="csv"
          readOnly={pending}
          value={csv}
          onChange={(e) => { setCsv(e.target.value); }}
          rows={14}
          placeholder={RESULT_CSV_EXAMPLE}
          className="w-full border border-[#333] bg-[#1c1c1c] px-3 py-2 font-mono text-sm text-[#f2eee6] outline-none focus:border-[#888]"
        />
        <p className="text-xs text-[#6d675e]">
          1行目は着順、以降は「券種,組み合わせ,取得PT」。取得PTは100PTあたりの値です。
          対応する券種は {SUPPORTED_TICKET_NAMES}。
        </p>
        <button
          type="button"
          onClick={() => { setCsv(RESULT_CSV_EXAMPLE); }}
          disabled={pending}
          className="border border-[#333] px-3 py-1.5 text-xs text-[#9a948a]"
        >
          記入例を入れる
        </button>
      </section>

      <section className="space-y-4">
        {preview === null ? (
          <p className="border border-dashed border-[#333] p-4 text-sm text-[#6d675e]">
            CSVを貼ると、読み取り結果とこのレースのスコアがここに出ます。
          </p>
        ) : preview.ok ? (
          <>
            <div className="border border-[#333] bg-[#1c1c1c] p-4 text-sm">
              <h3 className="mb-2 text-xs tracking-[0.16em] text-[#6d675e]">読み取り結果</h3>
              {preview.parsed.results ? (
                <p className="tabular-nums">
                  1着 <strong className="text-[#c9a227]">{preview.parsed.results.first}</strong>　2着{" "}
                  <strong>{preview.parsed.results.second}</strong>　3着{" "}
                  <strong>{preview.parsed.results.third}</strong>
                </p>
              ) : (
                <p className="text-[#9a948a]">着順の行がないため、着順は保存されません。</p>
              )}
              <p className="mt-1 text-xs text-[#6d675e]">{preview.parsed.rows}行を認識</p>
              <details className="mt-2 text-xs">
                <summary className="cursor-pointer">払戻の内訳を見る（100PTあたり）</summary>
                <ul className="mt-2 space-y-1 tabular-nums">
                  {TICKET_SPECS.flatMap(({ type, label }) =>
                    Object.entries(preview.parsed.gains.gains[type] ?? {}).map(([combo, pt]) => (
                      <li key={type + ":" + combo}>{label} {formatCombo(type, combo)}：{formatPt(pt)}</li>
                    )),
                  )}
                </ul>
              </details>
              {preview.parsed.ignored.length > 0 ? (
                <p className="mt-1 text-xs text-[#6d675e]">
                  未対応のため無視: {preview.parsed.ignored.join("・")}
                </p>
              ) : null}
            </div>

            <div className="border border-[#333] bg-[#1c1c1c] p-4">
              <h3 className="mb-2 text-xs tracking-[0.16em] text-[#6d675e]">
                このレースのスコア（プレビュー）
              </h3>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="text-left text-[#6d675e]">
                    <th className="py-1 pr-2 font-normal">メンバー</th>
                    <th className="py-1 pr-2 text-right font-normal">点</th>
                    <th className="py-1 pr-2 text-right font-normal">的中</th>
                    <th className="py-1 pr-2 text-right font-normal">持ち越し</th>
                    <th className="py-1 pr-2 text-right font-normal">付与PT</th>
                    <th className="py-1 pr-2 text-right font-normal">予想PT</th>
                    <th className="py-1 pr-2 text-right font-normal">取得PT</th>
                    <th className="py-1 text-right font-normal">合計PT</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.scores.map((score) => (
                    <tr
                      key={score.memberId}
                      className={`border-t border-[#2a2a2a] ${score.hitCount > 0 ? "bg-[rgba(201,162,39,0.16)]" : ""}`}
                    >
                      <td className="py-1 pr-2">{score.name}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{score.ticketCount}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{score.hitCount}</td>
                      <td className="py-1 pr-2 text-right tabular-nums text-[#9a948a]">
                        {formatPt(score.carryPt)}
                      </td>
                      <td className="py-1 pr-2 text-right tabular-nums text-[#9a948a]">
                        {formatPt(score.grantPt)}
                      </td>
                      <td className="py-1 pr-2 text-right tabular-nums text-[#9a948a]">
                        −{formatPt(score.betPt)}
                      </td>
                      <td className="py-1 pr-2 text-right tabular-nums">+{formatPt(score.gainPt)}</td>
                      <td className="py-1 text-right font-semibold tabular-nums">
                        {formatPt(score.totalPt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-[#6d675e]">
                合計PT = 持ち越しPT + 付与PT − 予想PT + 取得PT
              </p>
            </div>

            <button
              type="submit"
              disabled={pending}
              onClick={(event) => {
                if (!window.confirm("結果を確定します。以後このレースは編集できません。よろしいですか？")) {
                  event.preventDefault();
                }
              }}
              className="w-full bg-[#9b1c2c] px-4 py-3 text-sm text-[#f2eee6] disabled:opacity-50"
            >
              {pending ? "確定しています…" : "結果を確定してアーカイブ"}
            </button>
            <p className="text-xs text-[#d1707c]">
              確定すると印・コメント・予想・結果すべてが編集不可になります。
            </p>
          </>
        ) : (
          <p className="border border-[#9b1c2c] p-4 text-sm text-[#e0616e]">{preview.message}</p>
        )}

        {state?.error ? <p className="text-sm text-[#e0616e]">{state.error}</p> : null}
      </section>
    </form>
  );
}
