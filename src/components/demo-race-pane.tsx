"use client";

import { useEffect, useState } from "react";
import { deadlineMs, isBeforeDeadline } from "@/lib/deadline";
import { demoRaceView, playDemoRace } from "@/lib/demo-race-play";
import { DEMO_MEMBERS, type DemoRace } from "@/lib/demo-race-creation";
import { formatCombo, formatPt, ticketLabel } from "@/lib/tickets";
import { DeadlineBadge } from "./deadline-badge";
import { PurchaseForms } from "./purchase-forms";
import { RaceBoard } from "./race-board";
import { RaceTabs } from "./race-tabs";

type Play = Parameters<typeof playDemoRace>[2];

export function DemoRacePane({ draft, index, onPlay, onAnother }: {
  draft: DemoRace;
  index: number;
  onPlay: (memberId: string, play: Play) => void;
  onAnother?: () => void;
}) {
  const [memberId, setMemberId] = useState(draft.memberIds[0]);
  const { race, members, picks, tickets } = demoRaceView(draft, index, DEMO_MEMBERS);
  const member = members.find((m) => m.id === memberId) ?? members[0];
  const [open, setOpen] = useState(() => isBeforeDeadline(race.startAtMs));
  useEffect(() => {
    if (race.startAtMs === null) return;
    const limit = deadlineMs(race.startAtMs);
    let timer: number;
    function check() {
      window.clearTimeout(timer);
      const remaining = limit - Date.now();
      setOpen(remaining > 0);
      if (remaining > 0) timer = window.setTimeout(check, Math.min(remaining, 2_147_483_647));
    }
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [race.startAtMs]);

  function save(id: string, play: Play) {
    try {
      onPlay(id, play);
      return { saved: true };
    } catch (error) {
      if (!isBeforeDeadline(race.startAtMs)) setOpen(false);
      return { error: error instanceof Error && error.name === "Error" ? error.message : "このブラウザーに保存できませんでした。" };
    }
  }

  return <section className="mt-6 min-w-0 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="break-all text-xl font-semibold">{race.title}</h2>
      <DeadlineBadge startAtMs={race.startAtMs} withTime />
    </div>
    <p className="break-words text-sm text-[#c8c2b8]">{race.venue} {race.raceNumber} ／ {race.distance} ／ {race.raceDate} {race.startAt} JST</p>
    <div className="flex flex-wrap items-center gap-4">
      <label className="text-sm">入力する人
        <select className="ml-2 border border-[#555] bg-[#1c1c1c] px-2 py-1" value={member.id}
          onChange={(e) => setMemberId(e.target.value)}>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </label>
      {onAnother && <button type="button" className="border border-[#555] px-3 py-2" onClick={onAnother}>もう1件作る</button>}
    </div>
    <RaceTabs tabs={[
      { key: "marks", label: "印・コメント", content: <RaceBoard
        key={member.id} groupId={race.groupId} race={race} members={members} picks={picks}
        selectedMemberId={member.id} openAtRender={open}
        markAction={async (_g, _r, id, num, mark) => save(id, { kind: "mark", num, mark })}
        commentAction={async (_g, _r, id, comment) => save(id, { kind: "comment", comment })}
      /> },
      { key: "tickets", label: "予想・仮想買い目", content: <div className="space-y-6">
        {open ? <PurchaseForms key={member.id} groupId={race.groupId} race={race} member={member}
          marks={picks.find((p) => p.memberId === member.id)?.marks ?? {}}
          tickets={tickets.filter((t) => t.memberId === member.id)}
          switchPurchaseAction={async () => save(member.id, { kind: "manual" })}
          saveBudgetAction={async (_g, _r, _state, data) => save(member.id, { kind: "budget", value: String(data.get("autoBudgetPt") ?? "") })}
          addAction={async (_g, _r, ticketType, combos, pt) => save(member.id, { kind: "add", ticketType, combos, pt })}
          removeAction={async (_g, _r, _state, data) => save(member.id, { kind: "remove", ticketId: String(data.get("ticketId") ?? "") })}
        /> : <p role="status" className="text-sm text-[#c8c2b8]">締切後は閲覧のみです。買い目は変更できません。</p>}
        <section className="border border-[#444] p-4">
          <h3 className="mb-3 font-semibold">全員の仮想買い目</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {members.map((m) => {
              const bets = tickets.filter((t) => t.memberId === m.id);
              return <div key={m.id} className="space-y-1 border border-[#444] p-3 text-sm">
                <p>{m.name}：{bets.length}点／{formatPt(m.purchaseLimitPt - m.remainingPt)} PT</p>
                {bets.length ? <ul>{bets.map((b) => <li key={b.id}>{ticketLabel(b.ticketType)} {formatCombo(b.ticketType, b.combo)} ／ {formatPt(b.betPt)} PT</li>)}</ul>
                  : <p className="text-[#9a948a]">未登録</p>}
              </div>;
            })}
          </div>
        </section>
      </div> },
    ]} />
  </section>;
}
