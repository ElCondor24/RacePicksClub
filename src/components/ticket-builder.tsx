"use client";

import { useMemo, useState, useTransition } from "react";
import type { PurchaseActionState, addManualTicketsAction as AddManualTicketsAction } from "@/lib/purchase-actions";
import {
  MAX_MANUAL_BATCH,
  MODE_LABELS,
  TICKET_SPECS,
  availableModes,
  axisCountOptions,
  emptySelection,
  expand,
  formatCombo,
  formatPt,
  ticketSpec,
  type Selection,
  type SelectionMode,
} from "@/lib/tickets";
import type { Horse, RaceDetail, TicketType } from "@/lib/types";

const PT_PRESETS = [100, 200, 300, 500, 1000];

function HorseGrid({
  horses,
  marks,
  selected,
  onToggle,
  label,
  hint,
}: {
  horses: Horse[];
  marks: Record<string, string>;
  selected: number[];
  onToggle: (num: number) => void;
  label: string;
  hint?: string;
}) {
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-baseline gap-2">
        <span className="text-xs text-[#9a948a]">{label}</span>
        {hint ? <span className="text-xs text-[#6d675e]">{hint}</span> : null}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {horses.map((horse) => {
          const on = selected.includes(horse.num);
          const mark = marks[String(horse.num)];
          return (
            <button
              key={horse.num}
              type="button"
              onClick={() => onToggle(horse.num)}
              title={`${horse.num} ${horse.name}${horse.jockey ? ` / ${horse.jockey}` : ""}`}
              aria-pressed={on}
              className={`min-h-9 border px-2 py-1 text-left text-sm tabular-nums transition-colors ${
                on
                  ? "border-[#9b1c2c] bg-[#9b1c2c] text-[#f2eee6]"
                  : "border-[#333] bg-[#111] text-[#9a948a] hover:border-[#666]"
              }`}
            >
              {horse.num}番 {horse.name}{mark ? ` ${mark}` : ""}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function TicketBuilder({
  groupId,
  race,
  marks,
  memberName,
  carryPt,
  usedBetPt,
  remainingPt,
  ownedKeys,
  addAction,
}: {
  groupId: string;
  race: RaceDetail;
  marks: Record<string, string>;
  memberName: string;
  carryPt: number;
  usedBetPt: number;
  remainingPt: number;
  ownedKeys: string[];
  addAction: typeof AddManualTicketsAction;
}) {
  const [ticketType, setTicketType] = useState<TicketType>("trio");
  const [mode, setMode] = useState<SelectionMode>("box");
  const [selection, setSelection] = useState<Selection>(() => emptySelection("trio"));
  const [betPt, setBetPt] = useState(race.ptStep);
  const [state, setState] = useState<PurchaseActionState>({});
  const [pending, start] = useTransition();

  const spec = ticketSpec(ticketType);
  const modes = availableModes(ticketType);
  const owned = useMemo(() => new Set(ownedKeys), [ownedKeys]);

  const combos = useMemo(() => {
    try {
      return expand(ticketType, mode, selection);
    } catch {
      return [];
    }
  }, [ticketType, mode, selection]);

  const fresh = useMemo(
    () => combos.filter((combo) => !owned.has(`${ticketType}:${combo}`)),
    [combos, owned, ticketType],
  );

  const cost = fresh.length * betPt;
  const overBudget = cost > remainingPt;
  const tooMany = fresh.length > MAX_MANUAL_BATCH;
  const canSubmit = fresh.length > 0 && !overBudget && !tooMany && !pending;
  const step = modes.length > 1 ? 1 : 0;

  /** 券種を変えても選んだ馬は残す。列は新しい頭数に合わせて伸縮させる。 */
  function changeType(next: TicketType) {
    const nextSpec = ticketSpec(next);
    setSelection((s) => ({
      ...s,
      cols: Array.from({ length: nextSpec.size }, (_, i) => s.cols[i] ?? []),
      axisPos: Math.min(s.axisPos, nextSpec.size),
      axisCount: Math.min(Math.max(s.axisCount, 1), Math.max(1, nextSpec.size - 1)),
    }));
    setTicketType(next);
    const nextModes = availableModes(next);
    if (!nextModes.includes(mode)) setMode(nextModes[0]);
    setState({});
  }

  /** 選び方を変えても選んだ馬は残す。通常だけは各列1頭に絞る。 */
  function changeMode(next: SelectionMode) {
    if (next === "normal") {
      setSelection((s) => ({ ...s, cols: s.cols.map((col) => col.slice(0, 1)) }));
    }
    setMode(next);
    setState({});
  }

  function toggle(list: number[], num: number): number[] {
    return list.includes(num) ? list.filter((n) => n !== num) : [...list, num];
  }

  function togglePool(num: number) {
    setSelection((s) => ({ ...s, pool: toggle(s.pool, num) }));
    setState({});
  }

  function toggleCol(index: number, num: number) {
    setSelection((s) => {
      const cols = s.cols.map((col) => [...col]);
      const col = cols[index];
      if (col.includes(num)) cols[index] = col.filter((n) => n !== num);
      else cols[index] = mode === "normal" ? [num] : [...col, num];
      return { ...s, cols };
    });
    setState({});
  }

  // 軸と相手は独立に選べる。同じ馬を両方に入れてもよく、
  // 同じ馬が2度出る並びだけが自動で落ちる。
  function toggleAxis(num: number) {
    setSelection((s) => ({ ...s, axis: toggle(s.axis, num) }));
    setState({});
  }

  function togglePartner(num: number) {
    setSelection((s) => ({ ...s, partners: toggle(s.partners, num) }));
    setState({});
  }

  function submit() {
    if (!canSubmit) return;
    start(async () => {
      try {
        const result = await addAction(groupId, race.id, ticketType, fresh, betPt);
        setState(result);
        if (result.saved) setSelection(emptySelection(ticketType));
      } catch {
        setState({ error: "買い目を更新できませんでした。再読み込みしてご確認ください。" });
      }
    });
  }

  const axisOptions = axisCountOptions(ticketType);
  const colLabel = (index: number) => (spec.ordered ? `${index + 1}着` : `${index + 1}頭目`);

  return (
    <div className="space-y-4">
      <section className="border border-[#9b1c2c] bg-[#1c1c1c] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="tabular-nums">
            {memberName} の予想　持ち越し {formatPt(carryPt)}PT + 付与 {formatPt(race.grantPt)}PT
            − 予想 {formatPt(usedBetPt)}PT
          </span>
          <span className="text-[#c9a227]">
            残り {formatPt(remainingPt)}PT（{Math.floor(remainingPt / race.ptStep)}点分）
          </span>
        </div>
      </section>

      <section className="border border-[#333] bg-[#1c1c1c] p-4">
        <h3 className="mb-2 text-xs tracking-[0.16em] text-[#6d675e]">1. 券種</h3>
        <div className="flex flex-wrap gap-2">
          {TICKET_SPECS.map((s) => (
            <button
              key={s.type}
              type="button"
              onClick={() => changeType(s.type)}
              className={`border px-3 py-1.5 text-sm ${
                s.type === ticketType
                  ? "border-[#9b1c2c] bg-[#9b1c2c] text-[#f2eee6]"
                  : "border-[#333] text-[#9a948a] hover:border-[#666]"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </section>

      {modes.length > 1 ? (
        <section className="border border-[#333] bg-[#1c1c1c] p-4">
          <h3 className="mb-2 text-xs tracking-[0.16em] text-[#6d675e]">2. 選び方</h3>
          <div className="flex flex-wrap gap-2">
            {modes.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => changeMode(m)}
                className={`border px-3 py-1.5 text-sm ${
                  m === mode
                    ? "border-[#9b1c2c] bg-[#9b1c2c] text-[#f2eee6]"
                    : "border-[#333] text-[#9a948a] hover:border-[#666]"
                }`}
              >
                {MODE_LABELS[m]}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-4 border border-[#333] bg-[#1c1c1c] p-4">
        <h3 className="text-xs tracking-[0.16em] text-[#6d675e]">{step + 2}. 馬番</h3>

        {spec.size === 1 ? (
          <HorseGrid
            horses={race.horses} marks={marks}
            selected={selection.pool}
            onToggle={togglePool}
            label={`${spec.label}にする馬`}
            hint="選んだ頭数がそのまま点数になります"
          />
        ) : mode === "box" ? (
          <HorseGrid
            horses={race.horses} marks={marks}
            selected={selection.pool}
            onToggle={togglePool}
            label="ボックスに入れる馬"
            hint={`${spec.size}頭以上選ぶと組み合わせが出ます`}
          />
        ) : mode === "nagashi" ? (
          <div className="space-y-4">
            {axisOptions.length > 1 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#9a948a]">軸の頭数</span>
                {axisOptions.map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => {
                      setSelection((s) => ({ ...s, axisCount: count }));
                      setState({});
                    }}
                    className={`border px-3 py-1 text-sm ${
                      selection.axisCount === count
                        ? "border-[#9b1c2c] bg-[#9b1c2c] text-[#f2eee6]"
                        : "border-[#333] text-[#9a948a] hover:border-[#666]"
                    }`}
                  >
                    {count}頭軸
                  </button>
                ))}
                <span className="text-xs text-[#6d675e]">
                  1点に軸を{selection.axisCount}頭入れ、残り{spec.size - selection.axisCount}頭を相手から選びます
                </span>
              </div>
            ) : null}
            <HorseGrid
              horses={race.horses} marks={marks}
              selected={selection.axis}
              onToggle={toggleAxis}
              label="軸"
              hint={
                spec.ordered
                  ? "指定した着順に置きます"
                  : axisOptions.length > 1
                    ? "軸を多く選ぶと、その中の組み合わせごとに相手へ流します"
                    : "軸を複数選ぶと、それぞれを軸にした分がすべて出ます"
              }
            />
            {spec.ordered ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#9a948a]">軸の着順</span>
                {Array.from({ length: spec.size }, (_, i) => i + 1).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => setSelection((s) => ({ ...s, axisPos: pos }))}
                    className={`border px-3 py-1 text-sm ${
                      selection.axisPos === pos
                        ? "border-[#9b1c2c] bg-[#9b1c2c] text-[#f2eee6]"
                        : "border-[#333] text-[#9a948a] hover:border-[#666]"
                    }`}
                  >
                    {pos}着
                  </button>
                ))}
              </div>
            ) : null}
            <HorseGrid
              horses={race.horses} marks={marks}
              selected={selection.partners}
              onToggle={togglePartner}
              label="相手"
              hint="軸と同じ馬を選んでも構いません（同じ馬が重なる並びだけ除かれます）"
            />
          </div>
        ) : (
          <div className="space-y-4">
            {selection.cols.map((col, index) => (
              <HorseGrid
                key={index}
                horses={race.horses} marks={marks}
                selected={col}
                onToggle={(num) => toggleCol(index, num)}
                label={colLabel(index)}
                hint={mode === "normal" ? "1頭だけ選べます" : "複数選べます"}
              />
            ))}
          </div>
        )}
      </section>

      <section className="border border-[#333] bg-[#1c1c1c] p-4">
        <h3 className="mb-2 text-xs tracking-[0.16em] text-[#6d675e]">{step + 3}. 1点あたりのPT</h3>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-stretch border border-[#333]">
            <button
              type="button"
              onClick={() => setBetPt((pt) => Math.max(race.ptStep, pt - race.ptStep))}
              className="px-3 py-1.5 text-sm text-[#9a948a] hover:text-[#f2eee6]"
              aria-label={`${race.ptStep}PT減らす`}
            >
              −{race.ptStep}
            </button>
            <span className="min-w-[6rem] border-x border-[#333] px-3 py-1.5 text-right text-sm tabular-nums">
              {formatPt(betPt)} PT
            </span>
            <button
              type="button"
              onClick={() => setBetPt((pt) => pt + race.ptStep)}
              className="px-3 py-1.5 text-sm text-[#9a948a] hover:text-[#f2eee6]"
              aria-label={`${race.ptStep}PT増やす`}
            >
              +{race.ptStep}
            </button>
          </div>
          {PT_PRESETS.filter((pt) => pt >= race.ptStep && pt % race.ptStep === 0).map((pt) => (
            <button
              key={pt}
              type="button"
              onClick={() => setBetPt(pt)}
              className={`border px-3 py-1 text-sm tabular-nums ${
                pt === betPt
                  ? "border-[#9b1c2c] bg-[#9b1c2c] text-[#f2eee6]"
                  : "border-[#333] text-[#9a948a] hover:border-[#666]"
              }`}
            >
              {formatPt(pt)}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-[#6d675e]">
          {race.ptStep}PT単位。この束の全点に同じPTが乗ります。点ごとに変えたいときは束を分けて確定してください。
        </p>
      </section>

      <section className="border border-[#9b1c2c] bg-[#1c1c1c] p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="text-xs tracking-[0.16em] text-[#6d675e]">{step + 4}. 予想内容のプレビュー</h3>
          <p className="text-sm">
            <strong className="text-lg tabular-nums">{fresh.length}</strong> 点 ×{" "}
            <span className="tabular-nums">{formatPt(betPt)}PT</span> ={" "}
            <strong className="text-lg tabular-nums">{formatPt(cost)}PT</strong>
          </p>
        </div>

        <p className="mt-2 text-xs text-[#6d675e]">
          展開 {combos.length} 点
          {combos.length > fresh.length ? ` − 予想済み ${combos.length - fresh.length} 点` : ""} ={" "}
          {fresh.length} 点
        </p>

        {fresh.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {fresh.slice(0, 60).map((combo) => (
              <span
                key={combo}
                className="border border-[#333] px-2 py-0.5 text-xs tabular-nums text-[#c8c2b8]"
              >
                {formatCombo(ticketType, combo)}
              </span>
            ))}
            {fresh.length > 60 ? (
              <span className="px-2 py-0.5 text-xs text-[#6d675e]">ほか {fresh.length - 60} 点</span>
            ) : null}
          </div>
        ) : (
          <p className="mt-3 text-sm text-[#9a948a]">
            {combos.length > 0
              ? "選んだ組み合わせはすべて予想済みです。"
              : `馬番を選ぶと買い目が出ます（${spec.label}は${spec.size}頭で1点）。`}
          </p>
        )}

        {tooMany ? <p className="mt-2 text-sm text-[#e0616e]">一度に登録できるのは{MAX_MANUAL_BATCH}点までです。</p> : null}
        {overBudget ? (
          <p className="mt-2 text-sm text-[#e0616e]">
            PTが足りません（残り {formatPt(remainingPt)}PT）。1点あたりのPTを下げるか、点数を減らしてください。
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={submit}
            disabled={!canSubmit}
            className="bg-[#9b1c2c] px-4 py-2 text-sm text-[#f2eee6] disabled:cursor-not-allowed disabled:bg-transparent disabled:text-[#6d675e] disabled:outline disabled:outline-1 disabled:outline-[#333]"
          >
            {pending ? "登録しています…" : `この${fresh.length}点・${formatPt(cost)}PTを登録する`}
          </button>
          <button
            type="button"
            onClick={() => {
              setSelection(emptySelection(ticketType));
              setState({});
            }}
            className="border border-[#333] px-3 py-2 text-sm text-[#9a948a]"
          >
            選び直す
          </button>
        </div>

        {state.error ? <p role="alert" className="mt-3 text-sm text-[#e0616e]">{state.error}</p> : null}
        {state.saved ? <p role="status" className="mt-3 text-sm text-[#6aa87a]">登録しました。</p> : null}
      </section>
    </div>
  );
}
