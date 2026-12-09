"use client";

import { useEffect, useState } from "react";
import { deadlineMs, formatJstTime, formatRemaining } from "@/lib/deadline";

/**
 * 締切までの残り時間。表示のみで、実際の締切判定はサーバー側で行う。
 */
export function DeadlineBadge({
  startAtMs,
  withTime = false,
}: {
  startAtMs: number | null;
  withTime?: boolean;
}) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (startAtMs === null) {
    return (
      <span className="border border-[#444] px-2 py-0.5 text-xs text-[#9a948a]">発走時刻なし</span>
    );
  }

  const limit = deadlineMs(startAtMs);
  const prefix = withTime ? `締切 ${formatJstTime(limit)} まで ` : "締切まで ";

  if (now === null) {
    return (
      <span className="border border-[#444] px-2 py-0.5 text-xs tabular-nums text-[#9a948a]">
        {withTime ? `締切 ${formatJstTime(limit)}` : "締切"}
      </span>
    );
  }

  const remaining = limit - now;
  if (remaining <= 0) {
    return (
      <span className="border border-[#444] px-2 py-0.5 text-xs text-[#9a948a]">
        締切済み（{formatJstTime(limit)}）
      </span>
    );
  }

  const urgent = remaining <= 30 * 60 * 1000;
  return (
    <span
      className={`border px-2 py-0.5 text-xs tabular-nums ${
        urgent ? "border-[#9b1c2c] text-[#e0616e]" : "border-[#444] text-[#c8c2b8]"
      }`}
    >
      {prefix}
      {formatRemaining(remaining)}
    </span>
  );
}
