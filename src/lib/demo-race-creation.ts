import { AUTO_RULE_OPTIONS, validateAutoRules } from "./auto-tickets";
import { formatRaceImportCsv, MAX_RACE_CSV, parseRaceImportCsv } from "./race-import-csv";
import { playDemoRace, readDemoPlays, type Plays } from "./demo-race-play";
import type { GroupMember } from "./types";

export const DEMO_STORAGE_KEY = "rpc-race-creation-v1";
export const DEMO_RACE_LIMIT = 3;
export const DEMO_MEMBERS: GroupMember[] = ["A", "B", "C"].map((name, i) => ({
  id: name, name: `デモメンバー${name}`, sortOrder: i, active: true, balancePt: 0,
}));

const dayMs = 86_400_000;
const shiftMs = (9 - 3) * 3_600_000;

export function nextDemoReset(now: number) {
  return (Math.floor((now + shiftMs) / dayMs) + 1) * dayMs - shiftMs;
}

export function makeDemoSample(now: number) {
  return formatRaceImportCsv({
    title: "そよかぜ杯（架空）", venue: "デモ競馬場", raceNumber: "11R", distance: "芝1600m",
    raceDate: new Date(now + dayMs + 9 * 3_600_000).toISOString().slice(0, 10), startAt: "15:40",
    horses: [
      { waku: 1, num: 1, name: "デモホースA", jockey: "デモ騎手A" },
      { waku: 2, num: 2, name: "デモホースB", jockey: "デモ騎手B" },
      { waku: 3, num: 3, name: "デモホースC", jockey: "デモ騎手C" },
    ],
  });
}

export type DemoRace = {
  csv: string;
  memberIds: string[];
  grantPt: number;
  autoRules: Record<string, number> | null;
  plays?: Plays;
};
type DemoDay = { resetAt: number; races: DemoRace[] };

function validateRace(value: unknown): DemoRace {
  if (!value || typeof value !== "object") throw new Error("レース情報が不正です");
  const { csv, memberIds, grantPt, autoRules } = value as DemoRace;
  if (typeof csv !== "string") throw new Error("CSVを入力してください");
  const race = parseRaceImportCsv(csv);
  if (!Array.isArray(memberIds) || memberIds.length < 2 || memberIds.length > DEMO_MEMBERS.length ||
      new Set(memberIds).size !== memberIds.length ||
      memberIds.some((id) => !DEMO_MEMBERS.some((member) => member.id === id))) {
    throw new Error("架空の参加メンバーを2人以上選んでください");
  }
  if (!Number.isSafeInteger(grantPt) || grantPt < 100 || grantPt % 100 !== 0) {
    throw new Error("付与PTは100以上、100PT単位にしてください");
  }
  if (autoRules !== null) {
    if (!autoRules || Object.keys(autoRules).length !== AUTO_RULE_OPTIONS.length ||
        AUTO_RULE_OPTIONS.some(([key]) => !Object.hasOwn(autoRules, key))) {
      throw new Error("券種の配分が不正です");
    }
    validateAutoRules(autoRules);
  }
  const cleaned = { csv: formatRaceImportCsv(race), memberIds, grantPt, autoRules };
  const plays = (value as DemoRace).plays;
  return plays ? { ...cleaned, plays: readDemoPlays(plays, cleaned) } : cleaned;
}

export function readDemoDay(raw: string | null, now: number): DemoDay {
  const resetAt = nextDemoReset(now);
  if (raw && raw.length <= DEMO_RACE_LIMIT * (MAX_RACE_CSV + 140_000) + 4096) {
    try {
      const day = JSON.parse(raw);
      if (day.resetAt === resetAt && Array.isArray(day.races) && day.races.length <= DEMO_RACE_LIMIT) {
        return { resetAt, races: day.races.map(validateRace) };
      }
    } catch { /* Expired or invalid data is discarded locally. */ }
  }
  return { resetAt, races: [] };
}

export function addDemoRace(raw: string | null, data: FormData, now: number): DemoDay {
  const day = readDemoDay(raw, now);
  if (day.races.length >= DEMO_RACE_LIMIT) throw new Error("今日作成できるレースは3件までです");
  const field = (name: string) => String(data.get(name) ?? "").trim();
  const race = validateRace({
    csv: field("csv"),
    memberIds: data.getAll("memberId"),
    grantPt: Number(field("grantPt")),
    autoRules: field("autoEnabled") === "on"
      ? Object.fromEntries(AUTO_RULE_OPTIONS.map(([key]) => [key, field(`rule_${key}`) === "" ? NaN : Number(field(`rule_${key}`))]))
      : null,
  });
  return { ...day, races: [...day.races, race] };
}

export function updateDemoRace(raw: string | null, resetAt: number, index: number, memberId: string,
  play: Parameters<typeof playDemoRace>[2], now: number): DemoDay {
  const day = readDemoDay(raw, now);
  const race = Number.isInteger(index) && index >= 0 ? day.races[index] : undefined;
  if (resetAt !== day.resetAt || !race) throw new Error("体験データは初期化されました。レースを作り直してください");
  const plays = playDemoRace(race, memberId, play, now);
  return { ...day, races: day.races.map((r, n) => index === n ? { ...r, plays } : r) };
}
