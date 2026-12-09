"use client";

import { useActionState, useMemo, useState } from "react";
import { AUTO_RULE_OPTIONS, DEFAULT_RULES } from "@/lib/auto-tickets";
import { MAX_RACE_CSV, RACE_CSV_TEMPLATE, parseRaceImportCsv } from "@/lib/race-import-csv";
import { deadlineMs, formatJstTime, toStartAtMs } from "@/lib/deadline";
import { formatPt } from "@/lib/tickets";
import type { GroupMember } from "@/lib/types";

const INPUT = "border border-[#444] bg-[#111] px-2 py-1.5 outline-none focus:border-[#aaa]";
const BUTTON = "border border-[#555] px-3 py-2 text-sm disabled:opacity-50";
const PANEL = "space-y-3 border border-[#333] bg-[#1c1c1c] p-4";
const TABS = ["レース情報・出馬表", "参加メンバー", "予想のルール"] as const;

function downloadCsv(data: string, filename: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", data], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function NewRaceForm({ members, submitRaceAction, sampleCsv, browserOnly = false }: {
  members: GroupMember[];
  submitRaceAction: (state: { error?: string }, data: FormData) => Promise<{ error?: string }>;
  sampleCsv?: string;
  browserOnly?: boolean;
}) {
  const [tab, setTab] = useState<number>(0);
  const [state, action, submitting] = useActionState(submitRaceAction, { error: "" });
  const [csv, setCsv] = useState(() => browserOnly ? (sampleCsv ?? "") : "");
  const [fileError, setFileError] = useState("");
  const [checked, setChecked] = useState<string[]>(() => members.slice(0, 12).map((m) => m.id));
  const [newNames, setNewNames] = useState<string[]>([]);
  const [nameDraft, setNameDraft] = useState("");
  const [nameError, setNameError] = useState("");
  const [grantPt, setGrantPt] = useState("3000");
  const [autoOn, setAutoOn] = useState(true);
  const [rules, setRules] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(DEFAULT_RULES).map(([key, value]) => [key, String(value)])));

  const parsed = useMemo(() => {
    if (!csv.trim()) return { data: null, error: "" };
    try { return { data: parseRaceImportCsv(csv), error: "" }; }
    catch (error) { return { data: null, error: error instanceof Error ? error.message : "CSVを解析できません" }; }
  }, [csv]);
  const race = parsed.data;
  const startAtMs = race ? toStartAtMs(race.raceDate, race.startAt) : null;
  const grantsValid = Number.isSafeInteger(Number(grantPt)) && Number(grantPt) >= 100 && Number(grantPt) % 100 === 0;
  const memberCount = checked.length + newNames.length;
  const memberCountValid = memberCount >= 2 && memberCount <= 12;
  const ruleValues = Object.values(rules);
  const total = ruleValues.reduce((sum, value) => sum + (Number(value) || 0), 0);
  const rulesValid = total === 100 && ruleValues.every((value) => /^\d{1,3}$/.test(value) && Number(value) <= 100);
  const ready = !!race && !fileError && memberCountValid && grantsValid && (!autoOn || rulesValid);

  function addName() {
    const name = nameDraft.trim();
    if (!name) return;
    if (newNames.includes(name) || members.some((m) => m.name === name)) {
      setNameError("その名前は登録済みです。既存メンバーから選んでください");
      return;
    }
    if (memberCount >= 12) { setNameError("参加メンバーは12人までです"); return; }
    setNewNames((list) => [...list, name]);
    setNameDraft("");
    setNameError("");
  }

  async function loadFile(file: File) {
    setFileError("");
    try {
      if (file.size > MAX_RACE_CSV) throw new Error("CSVは64KB以内にしてください");
      const data = await file.arrayBuffer();
      try { setCsv(new TextDecoder("utf-8", { fatal: true }).decode(data)); }
      catch { setCsv(new TextDecoder("shift_jis", { fatal: true }).decode(data)); }
    } catch (error) {
      setFileError(error instanceof TypeError ? "CSVはUTF-8またはShift_JISで保存してください" : "CSVは64KB以内にしてください");
    }
  }


  return (
    <form action={action} className="mt-8 space-y-6" onSubmit={(event) => { if (!ready) event.preventDefault(); }}>
      <div role="tablist" aria-label="レース作成の項目" className="flex flex-wrap gap-1 border-b border-[#444]">
        {TABS.map((label, i) => (
          <button key={label} type="button" id={`race-tab-${i}`} role="tab" tabIndex={tab === i ? 0 : -1}
            aria-selected={tab === i} aria-controls={`race-panel-${i}`} onClick={() => setTab(i)}
            onKeyDown={(event) => {
              const next = event.key === "ArrowRight" ? (i + 1) % TABS.length :
                event.key === "ArrowLeft" ? (i + TABS.length - 1) % TABS.length :
                event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : null;
              if (next === null) return;
              event.preventDefault();
              setTab(next);
              document.getElementById(`race-tab-${next}`)?.focus();
            }}
            className={`px-3 py-2 text-sm ${tab === i ? "border-b-2 border-[#e0999f] text-[#f2eee6]" : "text-[#aaa49a]"}`}>
            {label}{i === 1 ? `（${memberCount}人）` : ""}
          </button>
        ))}
      </div>

      <section role="tabpanel" id="race-panel-0" aria-labelledby="race-tab-0" hidden={tab !== 0} className={PANEL}>
        <h2>レース情報・出馬表のCSV</h2>
        <p className="text-sm text-[#c8c2b8]">
          レース名・開催・R・距離・発走日時（JST）と、出走馬を1つのCSVで取り込みます。
        </p>
        <fieldset className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-sm">
              CSVファイル（UTF-8・Shift_JIS）
              <input type="file" accept=".csv,text/csv,text/plain" className="block max-w-full"
                onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void loadFile(file); }} />
            </label>
            <button type="button" className={BUTTON} onClick={() => downloadCsv(sampleCsv ?? RACE_CSV_TEMPLATE, "race-template.csv")}>CSVひな形をダウンロード</button>
            {sampleCsv && <button type="button" className={BUTTON} onClick={() => { setCsv(sampleCsv); setFileError(""); }}>架空のサンプルを入れる</button>}
          </div>
        </fieldset>
        <label className="block text-sm">
          CSVを貼り付け・編集
          <textarea name="csv" value={csv} maxLength={MAX_RACE_CSV} rows={7}
            onChange={(e) => { setCsv(e.target.value); setFileError(""); }}
            className={`mt-1 block w-full font-mono ${INPUT}`} />
        </label>
        {fileError && <p role="alert" className="text-sm text-[#f099a2]">{fileError}</p>}
        {parsed.error && <p role="alert" className="text-sm text-[#f099a2]">{parsed.error}</p>}
        {race && (
          <div className="space-y-2">
            <p className="text-sm" role="status">
              {race.title} ／ {race.venue} {race.raceNumber} ／ {race.distance}<br />
              {race.raceDate} {race.startAt} JST 発走（締切 {startAtMs === null ? "未設定" : formatJstTime(deadlineMs(startAtMs))}）・{race.horses.length}頭
            </p>
            <table className="w-full text-left text-sm">
              <thead><tr><th>枠番</th><th>馬番</th><th>馬名</th><th>騎手</th></tr></thead>
              <tbody>{race.horses.map((h) => <tr key={h.num} className="border-t border-[#333]">
                <td>{h.waku ?? "–"}</td><td>{h.num}</td><td>{h.name}</td><td>{h.jockey || "–"}</td>
              </tr>)}</tbody>
            </table>
          </div>
        )}
        <button type="button" className={BUTTON} onClick={() => { setTab(1); document.getElementById("race-tab-1")?.focus(); }}>参加メンバーへ →</button>
      </section>

      <section role="tabpanel" id="race-panel-1" aria-labelledby="race-tab-1" hidden={tab !== 1} className={PANEL}>
        <h2>参加メンバー</h2>
        <p className="text-sm text-[#c8c2b8]">今回参加する人を2〜12人選んでください。{!browserOnly && "新規メンバーはレース作成時にグループにも登録されます。"}</p>
        <div className="flex flex-wrap gap-3">
          {members.map((member) => <label key={member.id} className="flex items-center gap-2 border border-[#444] px-3 py-2 text-sm">
            <input type="checkbox" name="memberId" value={member.id} checked={checked.includes(member.id)}
              onChange={(e) => {
                if (e.target.checked && memberCount >= 12) { setNameError("参加メンバーは12人までです"); return; }
                setNameError("");
                setChecked(e.target.checked ? [...checked, member.id] : checked.filter((id) => id !== member.id));
              }} />
            {member.name}（{formatPt(member.balancePt)}）
          </label>)}
          {newNames.map((name) => <span key={name}>
            <input type="hidden" name="newMember" value={name} />
            <button type="button" aria-label={`${name}を外す`} className={BUTTON}
              onClick={() => { setNameError(""); setNewNames(newNames.filter((item) => item !== name)); }}>{name}（新規）×</button>
          </span>)}
        </div>
        {!browserOnly && <div className="flex gap-2">
          <input aria-label="新規メンバーの名前" maxLength={20} value={nameDraft}
            onChange={(e) => { setNameDraft(e.target.value); setNameError(""); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addName(); } }}
            placeholder="新規メンバーの名前" className={`min-w-0 flex-1 ${INPUT}`} />
          <button type="button" onClick={addName} className={BUTTON}>追加</button>
        </div>}
        {nameError && <p className="text-sm text-[#f099a2]" role="alert">{nameError}</p>}
        <button type="button" className={BUTTON} onClick={() => { setTab(2); document.getElementById("race-tab-2")?.focus(); }}>予想のルールへ →</button>
      </section>

      <section role="tabpanel" id="race-panel-2" aria-labelledby="race-tab-2" hidden={tab !== 2} className={PANEL}>
        <h2>予想のルール</h2>
        <label className="flex items-center gap-2 text-sm">付与PT
          <input name="grantPt" inputMode="numeric" value={grantPt}
            onChange={(e) => setGrantPt(e.target.value.replace(/[^\d]/g, ""))} className={`w-28 ${INPUT}`} />
          PT／人
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="autoEnabled" checked={autoOn} onChange={(e) => setAutoOn(e.target.checked)} />
          自動購入の共通配分を使う（{autoOn ? "ON" : "OFF"}）
        </label>
        {autoOn ? (
          <>
            <p className="text-sm text-[#c8c2b8]">◎を軸に、付与された仮想ポイントを100PT単位で配分します。合計を100%にしてください。</p>
            <div className="flex flex-wrap gap-3">
              {AUTO_RULE_OPTIONS.map(([key, label]) => <label key={key} className="inline-flex items-center gap-1 text-sm">
                {label}<input type="number" name={`rule_${key}`} min={0} max={100} step={1}
                  value={rules[key]} onChange={(e) => setRules({ ...rules, [key]: e.target.value })}
                  className={`w-16 ${INPUT}`} />%
              </label>)}
            </div>
            <p aria-live="polite" className={rulesValid ? "text-sm" : "text-sm text-[#f099a2]"}>合計 {total}%（100%が必要）</p>
          </>
        ) : <p className="text-sm text-[#c8c2b8]">印・コメントのみ。仮想ポイントでの買い目は自動作成しません。</p>}
      </section>

      {!ready && <p className="text-sm text-[#c8c2b8]">
        作成に必要：{[(!race || fileError) && "有効なCSV", !memberCountValid && "参加メンバー2〜12人",
          !grantsValid && "付与PT（100以上、100PT単位）", autoOn && !rulesValid && "配分の合計100%"].filter(Boolean).join("・")}
      </p>}
      {state.error && <p role="alert" className="text-sm text-[#f099a2]">{state.error}</p>}
      <button type="submit" disabled={!ready || submitting}
        className="w-full bg-[#9b1c2c] px-4 py-3 text-sm text-[#f2eee6] disabled:cursor-not-allowed disabled:opacity-40">
        {submitting ? "作成中…" : "レースを作成"}
      </button>
    </form>
  );
}
