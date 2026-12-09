"use client";

import { useState, type ReactNode } from "react";

export type RaceTab = {
  key: string;
  label: string;
  content: ReactNode;
};

export function RaceTabs({ tabs, initial }: { tabs: RaceTab[]; initial?: string }) {
  const [active, setActive] = useState(
    initial && tabs.some((tab) => tab.key === initial) ? initial : tabs[0]?.key,
  );
  const current = tabs.find((tab) => tab.key === active) ?? tabs[0];

  return (
    <div>
      <div className="flex flex-wrap border-b border-[#333]" role="tablist">
        {tabs.map((tab) => {
          const on = tab.key === current?.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setActive(tab.key)}
              className={`border-b-2 px-4 py-2 text-sm transition-colors ${
                on
                  ? "border-[#9b1c2c] font-medium text-[#f2eee6]"
                  : "border-transparent text-[#9a948a] hover:text-[#f2eee6]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div className="mt-6">{current?.content}</div>
    </div>
  );
}
