"use client";

import { useEffect, useState } from "react";
import { NewRaceForm } from "./new-race-form";
import {
  addDemoRace, DEMO_MEMBERS, DEMO_RACE_LIMIT, DEMO_STORAGE_KEY, makeDemoSample, readDemoDay,
} from "@/lib/demo-race-creation";
import { parseRaceImportCsv } from "@/lib/race-import-csv";
import { AUTO_RULE_OPTIONS } from "@/lib/auto-tickets";

export function BrowserRaceDemo() {
  const [day, setDay] = useState<ReturnType<typeof readDemoDay> | null>(null);
  const [sample, setSample] = useState("");
  const [active, setActive] = useState<number | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [formKey, setFormKey] = useState(0);

  useEffect(() => {
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      try {
        const now = Date.now();
        const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
        const current = readDemoDay(raw, now);
        if (raw && !current.races.length) window.localStorage.removeItem(DEMO_STORAGE_KEY);
        setDay(current);
        setSample(makeDemoSample(now));
        setStorageError(false);
        timer = window.setTimeout(refresh, current.resetAt - now + 10);
      } catch {
        setStorageError(true);
      }
    };
    const onStorage = (e: StorageEvent) => { if (e.key === DEMO_STORAGE_KEY || e.key === null) refresh(); };
    refresh();
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  async function submitRaceAction(_state: { error?: string }, data: FormData) {
    try {
      const next = addDemoRace(window.localStorage.getItem(DEMO_STORAGE_KEY), data, Date.now());
      window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(next));
      setDay(next);
      setActive(next.races.length - 1);
      return {};
    } catch (error) {
      return { error: error instanceof Error && error.name === "Error" ? error.message : "このブラウザーに保存できませんでした。" };
    }
  }

  if (storageError) return <p role="alert">このブラウザーのサイトデータの保存が無効なため、レース作成を体験できません。</p>;
  if (!day) return <p role="status">体験スペースを読み込み中…</p>;
  const selected = active === null ? undefined : day.races[active];
  const race = selected ? parseRaceImportCsv(selected.csv) : null;

  return (
    <>
      <p className="mt-4 text-sm text-[#c8c2b8]">今日の作成数：{day.races.length} / {DEMO_RACE_LIMIT} 件</p>
      {day.races.length > 0 && <ul className="mt-3 flex flex-wrap gap-2" aria-label="このブラウザーで作ったレース">
        {day.races.map((saved, i) => <li key={i}>
          <button type="button" className="border border-[#555] px-3 py-2"
            aria-pressed={i === active} onClick={() => setActive(i)}>{parseRaceImportCsv(saved.csv).title}</button>
        </li>)}
      </ul>}
      {selected && race ? <section className="mt-6 space-y-3 border border-[#555] p-4">
        <p role="status">このブラウザーにレースを作成しました。</p>
        <h2 className="text-xl font-semibold">{race.title}</h2>
        <p>{race.venue} {race.raceNumber} ／ {race.distance} ／ {race.raceDate} {race.startAt} JST</p>
        <p>参加：{DEMO_MEMBERS.filter((member) => selected.memberIds.includes(member.id)).map((member) => member.name).join("、")}</p>
        <p>付与：{selected.grantPt.toLocaleString("ja-JP")} PT／人</p>
        <p>自動配分：{selected.autoRules
          ? AUTO_RULE_OPTIONS.filter(([key]) => selected.autoRules![key] > 0)
              .map(([key, name]) => `${name} ${selected.autoRules![key]}%`).join("、")
          : "OFF"}</p>
        <h3 className="font-semibold">出馬表</h3>
        <ul>{race.horses.map((horse) => <li key={horse.num}>{horse.num}番 {horse.name} ／ {horse.jockey || "–"}</li>)}</ul>
        {day.races.length < DEMO_RACE_LIMIT && <button type="button" className="border border-[#555] px-3 py-2"
          onClick={() => { setActive(null); setFormKey((key) => key + 1); }}>もう1件作る</button>}
      </section> : day.races.length < DEMO_RACE_LIMIT
        ? <NewRaceForm key={formKey} members={DEMO_MEMBERS} submitRaceAction={submitRaceAction} sampleCsv={sample} browserOnly />
        : <p className="mt-4" role="status">今日は3件作成済みです。既存のレースを選ぶか、次の初期化をお待ちください。</p>}
    </>
  );
}
