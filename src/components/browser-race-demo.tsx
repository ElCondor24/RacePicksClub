"use client";

import { useEffect, useState } from "react";
import { DemoRacePane } from "./demo-race-pane";
import { NewRaceForm } from "./new-race-form";
import {
  addDemoRace, DEMO_MEMBERS, DEMO_RACE_LIMIT, DEMO_STORAGE_KEY, makeDemoSample, readDemoDay, updateDemoRace,
} from "@/lib/demo-race-creation";
import { parseRaceImportCsv } from "@/lib/race-import-csv";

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
        setActive((old) => old !== null && old < current.races.length ? old : null);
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
  return (
    <>
      <p className="mt-4 text-sm text-[#c8c2b8]">今日の作成数：{day.races.length} / {DEMO_RACE_LIMIT} 件</p>
      {day.races.length > 0 && <ul className="mt-3 flex flex-wrap gap-2" aria-label="このブラウザーで作ったレース">
        {day.races.map((saved, i) => <li key={i}>
          <button type="button" className="border border-[#555] px-3 py-2"
            aria-pressed={i === active} onClick={() => setActive(i)}>{parseRaceImportCsv(saved.csv).title}</button>
        </li>)}
      </ul>}
      {selected && active !== null ? <DemoRacePane key={day.resetAt + ":" + active} draft={selected} index={active}
        onPlay={(memberId, play) => {
          const next = updateDemoRace(window.localStorage.getItem(DEMO_STORAGE_KEY), day.resetAt, active, memberId, play, Date.now());
          window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(next));
          setDay(next);
        }}
        onAnother={day.races.length < DEMO_RACE_LIMIT ? () => { setActive(null); setFormKey((key) => key + 1); } : undefined}
      /> : day.races.length < DEMO_RACE_LIMIT
        ? <NewRaceForm key={formKey} members={DEMO_MEMBERS} submitRaceAction={submitRaceAction} sampleCsv={sample} browserOnly />
        : <p className="mt-4" role="status">今日は3件作成済みです。既存のレースを選ぶか、次の初期化をお待ちください。</p>}
    </>
  );
}
