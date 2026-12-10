"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import type { PredictionState, saveCommentAction as SaveCommentAction, setMarkAction as SetMarkAction } from "@/lib/actions";
import { deadlineMs, isBeforeDeadline } from "@/lib/deadline";
import { MARK_OPTIONS, markClass } from "@/lib/marks";
import type { Member, Pick, RaceDetail } from "@/lib/types";

function placeOf(num: number, results: RaceDetail["results"]): 1 | 2 | 3 | null {
  if (!results) return null;
  if (results.first === num) return 1;
  if (results.second === num) return 2;
  if (results.third === num) return 3;
  return null;
}

function placeRowClass(place: 1 | 2 | 3 | null): string {
  if (place === 1) return "place-1";
  if (place === 2) return "place-2";
  if (place === 3) return "place-3";
  return "";
}

export function RaceBoard({
  groupId,
  race,
  members,
  picks,
  selectedMemberId,
  openAtRender,
  markAction,
  commentAction,
}: {
  groupId: string;
  race: RaceDetail;
  members: Member[];
  picks: Pick[];
  selectedMemberId: string | null;
  openAtRender: boolean;
  markAction: typeof SetMarkAction;
  commentAction: typeof SaveCommentAction;
}) {
  const [locked, setLocked] = useState(false);
  const predictionsClosed = !openAtRender || locked;
  useEffect(() => {
    if (!openAtRender || race.startAtMs === null) return;
    const limit = deadlineMs(race.startAtMs);
    let timer: number | undefined;
    function syncDeadline() {
      window.clearTimeout(timer);
      const remaining = limit - Date.now();
      if (remaining <= 0) setLocked(true);
      else timer = window.setTimeout(syncDeadline, Math.min(remaining, 2_147_483_647));
    }
    syncDeadline();
    window.addEventListener("focus", syncDeadline);
    document.addEventListener("visibilitychange", syncDeadline);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", syncDeadline);
      document.removeEventListener("visibilitychange", syncDeadline);
    };
  }, [openAtRender, race.startAtMs]);
  const [error, setError] = useState("");
  const selected = members.find((m) => m.id === selectedMemberId) ?? null;
  const [pending, start] = useTransition();
  const [drafts, setDrafts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const member of members) {
      initial[member.id] = picks.find((p) => p.memberId === member.id)?.comment ?? "";
    }
    return initial;
  });
  const [saved, setSaved] = useState<Record<string, boolean>>({});

  const pickMap = useMemo(() => {
    const map = new Map<string, Pick>();
    for (const pick of picks) map.set(pick.memberId, pick);
    return map;
  }, [picks]);

  async function submitPrediction(save: () => Promise<PredictionState>): Promise<boolean> {
    if (predictionsClosed || !isBeforeDeadline(race.startAtMs)) {
      setLocked(true);
      return false;
    }
    try {
      setError("");
      const result = await save();
      if (result.closed) setLocked(true);
      if (result.error) {
        setError(result.error);
        return false;
      }
      return true;
    } catch {
      setError("予想を保存できませんでした。通信を確認してください。");
      return false;
    }
  }

  function markFor(memberId: string, horseNum: number): string {
    return pickMap.get(memberId)?.marks[String(horseNum)] ?? "";
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-[#9a948a]">◎ 本命　○ 対抗　▲ 単穴　△ 連下</p>
      {predictionsClosed ? (
        <p role="status" className="text-sm text-[#c8c2b8]">
          {race.startAtMs === null && !race.archived && race.settledAt === null
            ? "発走時刻が未設定のため、印・コメント・買い目は変更できません。"
            : "予想の受付は終了しました。印・コメント・買い目は変更できません。"}
        </p>
      ) : (
        <p className="text-sm text-[#9a948a]">
          {selected?.purchaseMode === "auto"
            ? "印を変更すると共通ルールに沿って買い目が自動更新されます。"
            : "手動では印・コメントと買い目を別々に保存します。画面の「予想」タブから買い目を指定できます。"}
        </p>
      )}
      {error ? <p role="alert" className="text-sm text-[#f099a2]">{error}</p> : null}

      <div className="overflow-x-auto border border-[#333] bg-[#1c1c1c]">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-[#333] text-left text-[#9a948a]">
              <th className="px-2 py-2 font-medium">馬番</th>
              <th className="px-2 py-2 font-medium">馬名</th>
              <th className="px-2 py-2 font-medium">騎手</th>
              {members.map((m) => (
                <th
                  key={m.id}
                  className={`px-2 py-2 text-center font-medium ${m.id === selected?.id ? "bg-[#2a2222] text-[#f2eee6]" : ""}`}
                >
                  {m.name}
                </th>
              ))}
              {race.results ? <th className="px-2 py-2 text-center font-medium">着</th> : null}
            </tr>
          </thead>
          <tbody>
            {race.horses.map((horse) => {
              const place = placeOf(horse.num, race.results);
              return (
                <tr key={horse.num} className={`border-b border-[#2a2a2a] ${placeRowClass(place)}`}>
                  <td className="px-2 py-1.5 font-semibold tabular-nums">{horse.num}</td>
                  <td className="px-2 py-1.5">{horse.name}</td>
                  <td className="px-2 py-1.5 text-[#c8c2b8]">{horse.jockey}</td>
                  {members.map((m) => {
                    const mark = markFor(m.id, horse.num);
                    const mine = !predictionsClosed && m.id === selected?.id;
                    return (
                      <td key={m.id} className={`px-1 py-1 text-center ${mine ? "bg-[#2a2222]" : ""}`}>
                        {mine ? (
                          <select
                            value={mark}
                            disabled={pending}
                            onChange={(e) => {
                              const mark = e.target.value;
                              start(async () => { await submitPrediction(() => markAction(groupId, race.id, m.id, horse.num, mark)); });
                            }}
                            aria-label={`${m.name}の${horse.num}番の印`}
                            className={`h-9 w-full min-w-[6.5rem] border border-[#333] bg-[#111] px-1 text-sm ${markClass(mark)}`}
                          >
                            {MARK_OPTIONS.map((option) => (
                              <option key={option.value || "none"} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className={`inline-block min-w-[1.5rem] text-xl ${markClass(mark)}`}>
                            {mark || ""}
                          </span>
                        )}
                      </td>
                    );
                  })}
                  {race.results ? (
                    <td className="px-2 py-1.5 text-center tabular-nums">{place ?? ""}</td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="border border-[#d7cfc2] bg-[#f4efe4] p-4 text-[#1a1714]">
        <h2 className="mb-3 text-sm font-semibold">予想コメント</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {members.map((m) => {
            const mine = !predictionsClosed && m.id === selected?.id;
            return (
              <div key={m.id} className="border border-[#d7cfc2] bg-[#fbf7ee] p-3">
                <div className="mb-1 text-sm font-medium">{m.name}</div>
                {mine ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      start(async () => {
                        const success = await submitPrediction(() => commentAction(groupId, race.id, m.id, drafts[m.id] ?? ""));
                        if (success) setSaved((current) => ({ ...current, [m.id]: true }));
                      });
                    }}
                  >
                    <textarea
                      value={drafts[m.id] ?? ""}
                      onChange={(e) => {
                        setDrafts((d) => ({ ...d, [m.id]: e.target.value }));
                        setSaved((current) => ({ ...current, [m.id]: false }));
                      }}
                      rows={3}
                      className="w-full resize-y border border-[#d7cfc2] bg-white p-2 text-sm outline-none"
                      placeholder="本線、相手、消しなど"
                    />
                    <div className="mt-2 flex items-center gap-3">
                      <button
                        type="submit"
                        disabled={pending}
                        className="bg-[#1a1714] px-2 py-1 text-xs text-[#f4efe4]"
                      >
                        コメントを保存
                      </button>
                      {saved[m.id] ? <span className="text-xs text-[#2f6b3a]">保存しました</span> : null}
                    </div>
                  </form>
                ) : (
                  <p className="min-h-[2.5rem] whitespace-pre-wrap text-sm">
                    {pickMap.get(m.id)?.comment || "（まだなし）"}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
