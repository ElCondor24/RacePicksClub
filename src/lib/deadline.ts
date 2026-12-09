/** 予想の締切は発走の10分前。 */
export const DEADLINE_LEAD_MS = 10 * 60 * 1000;

const JST = "Asia/Tokyo";

/** `2026-08-24` と `15:45` を JST として解釈し、UTC epoch ms にする。 */
export function toStartAtMs(raceDate: string, startAt: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raceDate)) return null;
  const time = normalizeTime(startAt);
  if (!time) return null;
  const ms = Date.parse(`${raceDate}T${time}:00+09:00`);
  return Number.isNaN(ms) ? null : ms;
}

export function normalizeTime(value: string): string | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function deadlineMs(startAtMs: number): number {
  return startAtMs - DEADLINE_LEAD_MS;
}

/** 締切前かどうか。発走時刻が未設定のレースは予想機能そのものを使えない。 */
export function isBeforeDeadline(startAtMs: number | null, now = Date.now()): boolean {
  if (startAtMs === null) return false;
  return now < deadlineMs(startAtMs);
}

/** 結果の入力は発走予定時刻以降。発走時刻が不明なレースは確定しない。 */
export function canRegisterResult(startAtMs: number | null, now = Date.now()): boolean {
  return startAtMs !== null && startAtMs <= now;
}

export function formatJstTime(ms: number): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: JST,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ms));
}

export function formatJstDate(ms: number): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: JST,
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

/** 残り時間を `02:14:30` の形にする。1日以上あるときは日数を前置きする。 */
export function formatRemaining(ms: number): string {
  if (ms <= 0) return "締切";
  const total = Math.floor(ms / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const clock = [hours, minutes, seconds].map((n) => String(n).padStart(2, "0")).join(":");
  return days > 0 ? `${days}日 ${clock}` : clock;
}
