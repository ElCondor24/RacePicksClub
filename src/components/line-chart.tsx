import { formatPt } from "@/lib/tickets";

export const SERIES_COLORS = [
  "#c9a227",
  "#6ea8ff",
  "#c45c6a",
  "#6aa87a",
  "#e0a33f",
  "#b18ad6",
  "#59b3ab",
  "#9a948a",
];

export type ChartSeries = {
  name: string;
  points: number[];
  color?: string;
};

const NICE_STEPS = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000];

function niceStep(range: number): number {
  for (const step of NICE_STEPS) {
    if (range / step <= 5) return step;
  }
  return NICE_STEPS[NICE_STEPS.length - 1];
}

/**
 * 所持PTの推移。0PTの基準線と終点のラベルを出す。
 * 依存を増やさないよう、サーバー側で組んだインラインSVGで描く。
 */
export function LineChart({
  series,
  labels,
  bars,
  height = 220,
}: {
  series: ChartSeries[];
  labels?: string[];
  bars?: number[];
  height?: number;
}) {
  const live = series.filter((s) => s.points.length > 1);
  if (live.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-[#9a948a]">
        確定したレースがまだありません。結果を登録するとここに推移が出ます。
      </p>
    );
  }

  const width = 720;
  const padLeft = 58;
  const padRight = 96;
  const padTop = 16;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const values = live.flatMap((s) => s.points).concat(bars ?? [], [0]);
  const rawMax = Math.max(...values);
  const rawMin = Math.min(...values);
  const step = niceStep(Math.max(rawMax - rawMin, 1));
  const max = Math.ceil(rawMax / step) * step || step;
  const min = Math.floor(rawMin / step) * step;
  const span = max - min || step;

  const count = Math.max(...live.map((s) => s.points.length));
  const x = (i: number) => padLeft + (count <= 1 ? plotW / 2 : (plotW * i) / (count - 1));
  const y = (value: number) => padTop + plotH - ((value - min) / span) * plotH;

  const ticks: number[] = [];
  for (let value = min; value <= max + 0.5; value += step) ticks.push(value);

  const zeroY = y(0);
  const barBase = Math.min(Math.max(zeroY, padTop), padTop + plotH);
  const barWidth = Math.max(4, Math.min(16, plotW / Math.max(count, 1) - 6));

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full min-w-[560px]"
        role="img"
        aria-label="所持PTの推移"
      >
        <g stroke="#282828" strokeWidth="1">
          {ticks.map((value) => (
            <line key={`g${value}`} x1={padLeft} x2={padLeft + plotW} y1={y(value)} y2={y(value)} />
          ))}
        </g>
        <line
          x1={padLeft}
          x2={padLeft + plotW}
          y1={zeroY}
          y2={zeroY}
          stroke="#4a4a4a"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />
        <g fill="#6d675e" fontSize="10" textAnchor="end" fontFamily="ui-monospace, monospace">
          {ticks.map((value) => (
            <text key={`t${value}`} x={padLeft - 8} y={y(value) + 3.5}>
              {value.toLocaleString("ja-JP")}
            </text>
          ))}
        </g>
        <text x="4" y={padTop - 4} fill="#6d675e" fontSize="10" fontFamily="ui-monospace, monospace">
          PT
        </text>

        {bars ? (
          <g fill="#333333">
            {bars.map((value, i) => {
              const top = Math.min(y(value), barBase);
              const barH = Math.abs(barBase - y(value));
              return (
                <rect
                  key={`b${i}`}
                  x={x(i + 1) - barWidth / 2}
                  y={top}
                  width={barWidth}
                  height={Math.max(barH, 1)}
                />
              );
            })}
          </g>
        ) : null}

        {live.map((s, index) => {
          const color = s.color ?? SERIES_COLORS[index % SERIES_COLORS.length];
          const points = s.points.map((value, i) => `${x(i)},${y(value)}`).join(" ");
          const last = s.points[s.points.length - 1];
          return (
            <g key={s.name}>
              <polyline
                points={points}
                fill="none"
                stroke={color}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <circle cx={x(s.points.length - 1)} cy={y(last)} r="3.4" fill={color} />
              <text
                x={padLeft + plotW + 10}
                y={y(last) + 3.5}
                fill={color}
                fontSize="11"
                fontFamily="ui-monospace, monospace"
              >
                {s.name} {formatPt(last)}
              </text>
            </g>
          );
        })}

        {labels && labels.length > 1 ? (
          <g fill="#6d675e" fontSize="10" fontFamily="ui-monospace, monospace">
            <text x={padLeft} y={height - 6}>
              {labels[1] ?? ""}
            </text>
            <text x={padLeft + plotW} y={height - 6} textAnchor="end">
              {labels[labels.length - 1] ?? ""}
            </text>
          </g>
        ) : null}
      </svg>
    </div>
  );
}
