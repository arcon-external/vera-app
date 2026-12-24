import { useState, type PointerEvent } from "react";
import type { CurrencyInfo } from "../../format";
import { formatMoney } from "../../format";
import { compactChartMoney } from "../../poReportChart";

// Issue #741: the admin month card's chart. The month so far as a running
// total, with the server's forecast for the rest of the month as a band to
// month end. It fills its container at any width: the SVG stretches, its
// strokes do not (non-scaling-stroke), and every label is HTML so type never
// distorts. Hovering the plot reads the running total for that day; the plot
// carries `data-chart-surface`, so the cursor map gives it a crosshair.

const W = 1000;
const H = 300;

/** The smallest 1/2/2.5/5 step that covers top in at most maxTicks gridlines. */
export function niceStep(top: number, maxTicks: number): number {
  if (top <= 0) return 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(top / maxTicks)));
  for (const scale of [1, 10, 100]) {
    for (const nice of [1, 2, 2.5, 5]) {
      const step = nice * magnitude * scale;
      if (Math.ceil(top / step) <= maxTicks) return step;
    }
  }
  return top;
}

export interface HomeMonthChartProps {
  daily: number[];
  daysInMonth: number;
  remainder: { low: number; base: number; high: number } | null;
  currency: CurrencyInfo | null;
  monthShort: string;
}

export function HomeMonthChart({ daily, daysInMonth, remainder, currency, monthShort }: HomeMonthChartProps) {
  const [hover, setHover] = useState<number | null>(null);
  const cumulative: number[] = [];
  let running = 0;
  for (const value of daily) {
    running += value;
    cumulative.push(running);
  }
  const actual = running;
  const top = actual + (remainder?.high ?? 0);
  const step = niceStep(top, 3);
  // Headroom above the highest point rather than a whole extra gridline.
  const yMax = top <= 0 ? 1 : Math.max(top * 1.08, step);
  const span = Math.max(daysInMonth - 1, 1);
  const x = (dayIndex: number) => (dayIndex / span) * W;
  const y = (value: number) => H - (value / yMax) * H;
  const last = Math.max(cumulative.length - 1, 0);
  const points = cumulative.length > 0 ? cumulative : [0];
  const line = points.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  const area = `0,${H} ${line} ${x(last).toFixed(1)},${H}`;
  const end = daysInMonth - 1;
  const band =
    remainder === null
      ? null
      : `${x(last)},${y(actual)} ${x(end)},${y(actual + remainder.high)} ${x(end)},${y(actual + remainder.low)}`;
  // An empty month draws the baseline only: a scale over nothing is noise.
  const ticks =
    top <= 0 ? [] : Array.from({ length: Math.ceil(top / step) }, (_, index) => step * (index + 1)).filter((tick) => tick < yMax);
  const short = (value: number) => compactChartMoney(currency, value);
  const full = (value: number) => (currency === null ? short(value) : formatMoney(currency, value));
  const todayPct = (x(last) / W) * 100;
  const xLabels = [1, 8, 15, 22, daysInMonth].map((day, index, all) => ({
    day,
    text: index === 0 || index === all.length - 1 ? `${day} ${monthShort}` : String(day),
  }));

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width <= 0 || cumulative.length === 0) return;
    const index = Math.round(((event.clientX - box.left) / box.width) * span);
    setHover(Math.min(Math.max(index, 0), cumulative.length - 1));
  };

  return (
    <figure className="min-w-0 pt-5">
      <div
        className="relative h-32"
        data-chart-surface=""
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((tick) => (
          <div
            key={tick}
            className="absolute inset-x-0 border-t border-dashed border-rule"
            style={{ top: `${100 - (tick / yMax) * 100}%` }}
          >
            <span className="tnum absolute -top-[18px] left-0 whitespace-nowrap text-caption text-ink-400">
              {short(tick)}
            </span>
          </div>
        ))}
        <div className="absolute inset-x-0 bottom-0 border-t border-rule-strong" />
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full overflow-visible"
          role="img"
          aria-label={`Running total of saved purchase orders this month: ${full(actual)}${
            remainder
              ? `, projected ${full(actual + remainder.low)} to ${full(actual + remainder.high)} by month end`
              : ""
          }`}
        >
          <polygon points={area} className="fill-accent-100/60" />
          {band ? (
            <polygon points={band} className="fill-accent-50 stroke-accent-200" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ) : null}
          {remainder ? (
            <line
              x1={x(last)}
              y1={y(actual)}
              x2={x(end)}
              y2={y(actual + remainder.base)}
              className="stroke-accent-500"
              strokeWidth={2}
              strokeDasharray="5 5"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          <polyline
            points={line}
            fill="none"
            className="stroke-accent-700"
            strokeWidth={2.5}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="pointer-events-none absolute inset-y-0 border-l border-ink-300" style={{ left: `${todayPct}%` }} aria-hidden="true">
          <span
            className="absolute -left-[5px] h-2.5 w-2.5 rounded-full border-2 border-white bg-accent-700 shadow-card"
            style={{ top: `calc(${(y(actual) / H) * 100}% - 5px)` }}
          />
        </div>
        {hover !== null ? (
          <div
            className="pointer-events-none absolute inset-y-0 border-l border-dashed border-ink-400"
            style={{ left: `${(x(hover) / W) * 100}%` }}
            aria-hidden="true"
          >
            <span
              className={`tnum absolute -top-6 whitespace-nowrap rounded-md bg-ink-900 px-2 py-0.5 text-caption text-white ${
                hover > span / 2 ? "right-1" : "left-1"
              }`}
            >
              {hover + 1} {monthShort} · {short(cumulative[hover])}
            </span>
          </div>
        ) : null}
      </div>
      <div className="relative mt-2 h-4" aria-hidden="true">
        {xLabels.map((label, index) => (
          <span
            key={label.day}
            className={`tnum absolute whitespace-nowrap text-caption text-ink-400 ${
              index === 0 ? "" : index === xLabels.length - 1 ? "-translate-x-full" : "-translate-x-1/2"
            }`}
            style={{ left: `${((label.day - 1) / span) * 100}%` }}
          >
            {label.text}
          </span>
        ))}
      </div>
    </figure>
  );
}
