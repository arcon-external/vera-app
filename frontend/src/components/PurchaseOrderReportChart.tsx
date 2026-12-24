// Issue #631: the Purchase Order performance chart.
//
// One hand-written SVG, one pure geometry module, no charting dependency. The
// server's normalized report is the only source of every figure; this
// component derives pixels, not money. It owns its hover/touch/keyboard state
// so moving the cursor never re-renders the Reports page or its tables.
//
// Honesty rules encoded here:
// - amount, capital and margin share one zero-inclusive money axis and a
//   zero baseline, so a negative margin draws below zero;
// - the uncosted part is a hatch inside the amount column, never an extra
//   segment above it;
// - issue #724: money bars live in the upper panel and margin % lives in its
//   own lower panel on a left percentage axis aligned to the money axis;
// - the margin percentage domain is built from complete actual periods only;
//   partial/in-progress points are hollow with dashed connectors, and values
//   outside the domain clamp to the edge with an outward arrow and true value;
// - a null is a gap, never 0%;
// - projected buckets are hatched, outlined, behind a labelled divider and in
//   a low-high amount band (never a fake margin band); the margin % line and
//   category lines stay on actual periods;
// - the table is the keyboard/screen-reader path, and the chart adds one
//   focus cursor rather than one tab stop per period.

import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  RefObject,
} from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CurrencyInfo } from "../format";
import { formatMoney } from "../format";
import type {
  PurchaseOrderReportCurrentProjection,
  PurchaseOrderReportData,
  PurchaseOrderReportCurrentProjectionBasis,
} from "../poReport";
import {
  buildReportChart,
  CHART_CATEGORY_ORDER,
  compactChartMoney,
  formatPercentTick,
  layoutReportChart,
  type ReportChartBucket,
  type ReportChartCategory,
  type ReportChartLayout,
  type ReportChartModel,
} from "../poReportChart";
import { PurchaseOrderReportPeriodToggle } from "./PurchaseOrderReportPeriod";
import {
  PurchaseOrderReportProjectionStatus,
  PurchaseOrderReportProjectionSummary,
} from "./PurchaseOrderReportProjectionSummary";
import {
  formatReportBps,
  formatReportCount,
  formatReportDate,
  projectionSourceLabel,
  reportPeriodLabel,
  type ReportPeriodMode,
} from "../poReportPage";
import { Card, SectionHeading } from "./ui";

export interface PurchaseOrderReportChartProps {
  report: PurchaseOrderReportData;
  /** Null when the app's catalogue cannot name the report currency. */
  currency: CurrencyInfo | null;
  /** The active Month/Year current-period mode, or null for a custom range. */
  period?: ReportPeriodMode | null;
  onPeriodChange?: (period: ReportPeriodMode | null) => void;
  /**
   * Issue #644: the Reports overview owns the heading, period toggle and card.
   * Embedded mode therefore drops those three pieces and moves the detailed
   * method/notes into one native Details region, while keeping the exact report
   * reference, chart geometry and accessible description. The default keeps
   * every existing standalone caller unchanged.
   */
  embedded?: boolean;
  /**
   * The per-period margin series label. The Reports page passes
   * "Overall PO margin % (per period)" for All categories, or
   * "PO margin % — <category>" when one category is filtered. The default
   * keeps the all-categories wording.
   */
  marginScopeLabel?: string;
  /**
   * Issue #724: category lines to draw on first render. Omitted means every
   * category line is drawn; the chart's own chips remain the toggles.
   */
  initialVisibleCategories?: readonly string[];
  /** Whether the overall PO margin % line starts shown. Defaults to true. */
  initialOverallVisible?: boolean;
}

const SERIES = {
  amount: "#2e6866",
  capital: "#9c7337",
  marginPositive: "#387d59",
  marginNegative: "#ad453d",
  marginLine: "#1c1b19",
  grid: "#e6e3dc",
  rule: "#8a887e",
  axis: "#67655d",
  accent: "#295453",
  band: "#eef7f6",
  bandEdge: "#7fbfbc",
  projection: "#2f6fb0",
  paper: "#ffffff",
  title: "#3d3c37",
  projectedRegion: "#f2f7f6",
} as const;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

// Before the first paint on the client, so the measured width and the entry
// class land without a flash of the 960px fallback or of the final marks.
// During SSR there is no layout pass, so the server uses the inert effect.
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia(REDUCED_MOTION_QUERY).matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const apply = () => setReduced(query.matches);
    apply();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", apply);
      return () => query.removeEventListener("change", apply);
    }
    query.addListener(apply);
    return () => query.removeListener(apply);
  }, []);
  return reduced;
}

/**
 * The width the chart lays out at before it can measure its container: the
 * server-rendered/static markup and the first client render. The app never
 * sets it; the UI snapshot harness provides the real container width for
 * each viewport, because a static page cannot run the measurement.
 */
export const ReportChartInitialWidthContext = createContext(960);

function useMeasuredWidth(): {
  width: number;
  surfaceRef: RefObject<HTMLDivElement | null>;
  attachSurface: (node: HTMLDivElement | null) => void;
} {
  const initialWidth = useContext(ReportChartInitialWidthContext);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const [width, setWidth] = useState(initialWidth);
  // A callback ref, not a mount-only effect: the surface can appear after the
  // first render (an unknown currency resolving, a tab becoming visible), and
  // it must be measured and observed whenever it does.
  const attachSurface = useCallback((node: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    surfaceRef.current = node;
    if (node === null) return;
    const measure = () => {
      const next = Math.round(
        node.clientWidth > 0 ? node.clientWidth : node.getBoundingClientRect().width
      );
      if (next > 0) setWidth(next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observerRef.current = observer;
  }, []);
  useEffect(() => () => observerRef.current?.disconnect(), []);
  return { width, surfaceRef, attachSurface };
}

function bucketTitle(bucket: string): string {
  if (bucket === "year") return "Yearly";
  if (bucket === "quarter") return "Quarterly";
  if (bucket === "day") return "Daily";
  return "Monthly";
}

function chartViewHint(bucket: string, period: ReportPeriodMode | null): string {
  if (period === "month") return "Month view, daily";
  if (period === "year") return "Year view, monthly";
  return bucketTitle(bucket);
}

function money(currency: CurrencyInfo | null, minor: number): string {
  return currency === null ? "-" : formatMoney(currency, minor);
}

function nearestBucket(layout: ReportChartLayout, contentX: number): number | null {
  if (layout.centers.length === 0 || layout.groupWidth <= 0) return null;
  const relative = (contentX - layout.plot.x) / layout.groupWidth - 0.5;
  return Math.max(
    0,
    Math.min(layout.centers.length - 1, Math.round(relative))
  );
}

// A label beside the projected divider reads to its right, unless that would
// run off the drawing; then it ends just left of the divider instead.
function dividerLabelFits(layout: ReportChartLayout, text: string): boolean {
  return (layout.dividerX ?? 0) + 6 + text.length * 6.4 <= layout.width - 2;
}

function dividerLabelX(layout: ReportChartLayout, text: string): number {
  const x = layout.dividerX ?? 0;
  return dividerLabelFits(layout, text) ? x + 6 : x - 6;
}

function dividerLabelAnchor(
  layout: ReportChartLayout,
  text: string
): "start" | "end" {
  return dividerLabelFits(layout, text) ? "start" : "end";
}

function clampArrowPath(
  x: number,
  y: number,
  direction: "high" | "low"
): string {
  return direction === "high"
    ? `M ${x.toFixed(2)} ${(y - 8).toFixed(2)} L ${(x - 4).toFixed(2)} ${(y - 1).toFixed(2)} L ${(x + 4).toFixed(2)} ${(y - 1).toFixed(2)} Z`
    : `M ${x.toFixed(2)} ${(y + 8).toFixed(2)} L ${(x - 4).toFixed(2)} ${(y + 1).toFixed(2)} L ${(x + 4).toFixed(2)} ${(y + 1).toFixed(2)} Z`;
}

function basisLine(
  basis: PurchaseOrderReportCurrentProjectionBasis,
  mode: string
): string {
  const units =
    mode === "day"
      ? `${formatReportCount(basis.units)} elapsed ${
          basis.units === 1 ? "day" : "days"
        }`
      : `${formatReportCount(basis.units)} complete ${
          basis.units === 1 ? "month" : "months"
        }`;
  return `${units} · ${formatReportCount(basis.poCount)} ${
    basis.poCount === 1 ? "PO" : "POs"
  } observed · as of ${formatReportDate(basis.asOf)}`;
}

function categoryScopeName(report: PurchaseOrderReportData): string {
  const code = report.filter.category;
  const row = report.categories.find(
    (entry) => entry.businessCategory === code
  );
  if (row !== undefined && row.label.trim() !== "") return row.label;
  if (code === "UNASSIGNED") return "Unassigned";
  return code;
}

function ChartTooltip({
  bucket,
  bucketIndex,
  model,
  current,
  currency,
  tooltipRef,
  maxWidth,
}: {
  bucket: ReportChartBucket;
  bucketIndex: number;
  model: ReportChartModel;
  current: PurchaseOrderReportCurrentProjection;
  currency: CurrencyInfo;
  tooltipRef: RefObject<HTMLDivElement | null>;
  maxWidth: number;
}) {
  const projected = bucket.projected;
  const remainder = bucket.remainder;
  type TooltipRow = {
    label: string;
    value: string;
    negative?: boolean;
    swatch?: ReactNode;
    marginKey?: string;
  };
  let rows: TooltipRow[];
  if (projected && bucket.projectedDetail !== null) {
    rows = [
      {
        label: "Amount low",
        value: money(currency, bucket.projectedDetail.amountLowMinor),
      },
      {
        label: "Amount base",
        value: money(currency, bucket.projectedDetail.amountBaseMinor),
      },
      {
        label: "Amount high",
        value: money(currency, bucket.projectedDetail.amountHighMinor),
      },
      {
        label: "Capital",
        value: money(currency, bucket.capitalMinor),
      },
      {
        label: "Projected margin",
        value: money(currency, bucket.marginMinor),
        negative: bucket.marginMinor < 0,
      },
      {
        label: "Projected margin %",
        value: formatReportBps(bucket.marginBps),
      },
      {
        label: "Sample",
        value: formatReportCount(bucket.projectedDetail.sampleSize),
      },
      {
        label: "Basis",
        value: projectionSourceLabel(bucket.projectedDetail.source),
      },
    ];
  } else {
    const marginRows: Array<{
      key: string;
      label: string;
      bps: number | null;
      swatch: ReactNode;
    }> = [
      ...(model.overallVisible
        ? [
            {
              key: "overall",
              label: "PO margin %",
              bps: bucket.marginBps,
              swatch: (
                <span
                  data-tooltip-swatch
                  aria-hidden="true"
                  className="inline-block h-0.5 w-3.5 shrink-0 rounded-full bg-ink-100"
                />
              ),
            },
          ]
        : []),
      ...model.categories
        .filter((category) => category.visible)
        .map((category) => {
          const percent =
            bucketIndex >= 0 && bucketIndex < category.values.length
              ? category.values[bucketIndex]
              : null;
          return {
            key: category.code,
            label: `${category.code} margin %`,
            bps: percent === null ? null : Math.round(percent * 100),
            swatch: (
              <span data-tooltip-swatch aria-hidden="true" className="shrink-0">
                {categorySwatch(category)}
              </span>
            ),
          };
        }),
    ].sort((left, right) => {
      if (left.bps === null && right.bps === null) return 0;
      if (left.bps === null) return 1;
      if (right.bps === null) return -1;
      return right.bps - left.bps;
    });
    rows = [
      { label: "PO count", value: formatReportCount(bucket.poCount ?? 0) },
      { label: "Amount", value: money(currency, bucket.amountMinor) },
      {
        label: "Costed",
        value: money(currency, bucket.costedMinor ?? 0),
      },
      {
        label: "Uncosted",
        value: money(currency, bucket.uncostedMinor ?? 0),
      },
      { label: "Capital", value: money(currency, bucket.capitalMinor) },
      {
        label: "Margin",
        value: money(currency, bucket.marginMinor),
        negative: bucket.marginMinor < 0,
      },
      ...marginRows.map((row) => ({
        label: row.label,
        value: formatReportBps(row.bps),
        swatch: row.swatch,
        marginKey: row.key,
      })),
      { label: "Coverage", value: formatReportBps(bucket.coverageBps) },
    ];
  }

  if (remainder !== null && !projected) {
    rows.push(
      {
        label: "Remainder low (projected)",
        value: money(currency, remainder.low),
      },
      {
        label: "Remainder base (projected)",
        value: money(currency, remainder.base),
      },
      {
        label: "Remainder high (projected)",
        value: money(currency, remainder.high),
      }
    );
  }

  const status = projected
    ? "Projected"
    : bucket.inProgress
      ? "In progress"
      : bucket.partial
        ? "Partial"
        : "Actual";
  const statusClass = projected
    ? "bg-accent-700 text-accent-100"
    : "bg-ink-800 text-ink-100";

  return (
    <div
      ref={tooltipRef}
      data-chart-tooltip
      aria-hidden="true"
      className="pointer-events-none absolute left-0 top-0 z-20 w-max rounded-lg border border-ink-700 bg-ink-950 p-2.5 text-left text-[12px] leading-[17px] text-ink-50 shadow-pop motion-reduce:transition-none"
      style={{
        maxWidth,
        transform: "translate3d(-9999px, -9999px, 0)",
        willChange: "transform",
      }}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <p className="font-semibold text-ink-50">
          {reportPeriodLabel(bucket.periodStart, model.bucket)}
        </p>
        <span
          className={`rounded px-1.5 py-0.5 text-micro-xs font-semibold uppercase tracking-[0.06em] ${statusClass}`}
        >
          {status}
        </span>
        {projected ? (
          <span className="rounded bg-ink-800 px-1.5 py-0.5 text-micro-xs font-semibold uppercase tracking-[0.06em] text-ink-100">
            Estimate
          </span>
        ) : null}
        {remainder !== null && !projected ? (
          <span className="rounded bg-ink-800 px-1.5 py-0.5 text-micro-xs font-semibold uppercase tracking-[0.06em] text-ink-100">
            Remainder projected
          </span>
        ) : null}
      </div>
      <dl className="mt-1.5 grid gap-0.5">
        {rows.map((row) => (
          <div
            key={row.marginKey ?? row.label}
            data-tooltip-margin-row={row.marginKey}
            className="flex items-baseline justify-between gap-3"
          >
            <dt className="flex items-center gap-1.5 text-ink-300">
              {row.swatch}
              {row.label}
            </dt>
            <dd
              className={`tnum whitespace-nowrap text-right font-medium ${
                row.negative ? "text-danger-300" : "text-ink-50"
              }`}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      {projected ? (
        <p className="mt-1.5 border-t border-ink-800 pt-1.5 text-[11px] leading-[15px] text-ink-300">
          Basis: {basisLine(current.basis, current.mode)}. Estimate from the
          current-period sample, never actual evidence.
        </p>
      ) : remainder !== null && current.mode !== "none" ? (
        <p className="mt-1.5 border-t border-ink-800 pt-1.5 text-[11px] leading-[15px] text-ink-300">
          Basis: {basisLine(current.basis, current.mode)}. The remainder is an
          estimate, never actual evidence.
        </p>
      ) : null}
    </div>
  );
}

function LegendSwatch({
  color,
  hatched = false,
  outlined = false,
}: {
  color: string;
  hatched?: boolean;
  outlined?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2.5 w-3.5 shrink-0 rounded-[2px]"
      style={{
        backgroundColor: color,
        backgroundImage: hatched
          ? "repeating-linear-gradient(45deg, transparent 0 2px, rgba(255,255,255,0.85) 2px 3.5px)"
          : undefined,
        border: outlined ? `1px dashed ${color}` : undefined,
      }}
    />
  );
}

function categorySwatch(category: ReportChartCategory) {
  return (
    <svg width="18" height="8" aria-hidden="true" className="shrink-0">
      <line
        x1="0"
        y1="4"
        x2="18"
        y2="4"
        stroke={category.color}
        strokeWidth="2"
        strokeDasharray={category.dash === "0" ? undefined : category.dash}
      />
    </svg>
  );
}

const LEGEND_ROW_LABEL =
  "flex h-7 items-center text-micro font-medium uppercase tracking-[0.12em] text-ink-500";
const LEGEND_ITEM =
  "inline-flex h-7 items-center gap-1.5 whitespace-nowrap text-caption text-ink-600";

function ChartLegend({
  model,
  marginLabel,
  onToggle,
  onToggleOverall,
  highlightedCategory,
  onHighlight,
  forecast,
}: {
  model: ReportChartModel;
  marginLabel: string;
  onToggle: (code: string) => void;
  onToggleOverall: () => void;
  highlightedCategory: string | null;
  onHighlight: (code: string | null) => void;
  /** Embedded mode: the forecast status row, first in the same grid. */
  forecast?: ReactNode;
}) {
  const moneyItems = [
    { label: "Amount", color: SERIES.amount },
    { label: "Capital", color: SERIES.capital },
    { label: "Margin", color: SERIES.marginPositive },
  ];
  const projected = model.projectedCount > 0 || model.hasRemainder;
  // One grid: the row labels share a column and every item is one 28px row
  // high, so "Money" and "Margin %" sit on the same line as their first item
  // and the category toggles are exactly as tall as the static keys.
  return (
    <div
      role="group"
      aria-label="Chart legend"
      className="mb-4 grid grid-cols-1 items-start gap-x-3 gap-y-1 sm:grid-cols-[4.5rem_minmax(0,1fr)]"
    >
      {forecast !== undefined ? (
        <>
          <span className={LEGEND_ROW_LABEL}>Forecast</span>
          <div className="flex min-h-7 min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-1">
            {forecast}
          </div>
        </>
      ) : null}
      <span className={LEGEND_ROW_LABEL}>Money</span>
      <ul
        aria-label="Money key"
        className="flex min-w-0 flex-wrap items-center gap-x-4"
      >
        {moneyItems.map((item) => (
          <li key={item.label} className={LEGEND_ITEM}>
            <LegendSwatch color={item.color} />
            {item.label}
          </li>
        ))}
        {model.hasNegativeMargin ? (
          <li className={LEGEND_ITEM}>
            <LegendSwatch color={SERIES.marginNegative} />
            Negative margin
          </li>
        ) : null}
        {model.hasUncosted ? (
          <li className={LEGEND_ITEM}>
            <LegendSwatch color={SERIES.amount} hatched />
            Uncosted
          </li>
        ) : null}
        {projected ? (
          <li className={LEGEND_ITEM}>
            <LegendSwatch color={SERIES.accent} hatched outlined />
            Projected
          </li>
        ) : null}
        {projected ? (
          <li className={LEGEND_ITEM}>
            <svg width="14" height="12" aria-hidden="true" className="shrink-0">
              <line x1="7" y1="1" x2="7" y2="11" stroke={SERIES.bandEdge} strokeWidth="1.2" strokeDasharray="3 2" />
              <line x1="3" y1="1" x2="11" y2="1" stroke={SERIES.bandEdge} strokeWidth="1.2" />
              <line x1="3" y1="11" x2="11" y2="11" stroke={SERIES.bandEdge} strokeWidth="1.2" />
            </svg>
            Low-high range
          </li>
        ) : null}
        {model.projectedCount > 0 ? (
          <li className={LEGEND_ITEM}>
            <svg width="18" height="8" aria-hidden="true" className="shrink-0">
              <line
                x1="0"
                y1="4"
                x2="18"
                y2="4"
                stroke={SERIES.projection}
                strokeWidth="2"
                strokeDasharray="4 3"
              />
            </svg>
            Projected (base)
          </li>
        ) : null}
      </ul>

      <span className={LEGEND_ROW_LABEL}>Margin %</span>
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
        <ul
          aria-label="Margin percentage key"
          className="flex flex-wrap items-center gap-x-4"
        >
          {model.percentScale !== null || model.marginLinesHidden ? (
            <li>
              <button
                type="button"
                data-overall-toggle=""
                aria-pressed={model.overallVisible}
                aria-label={`Show or hide the ${marginLabel} line`}
                onClick={onToggleOverall}
                className={`inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-caption transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
                  model.overallVisible
                    ? "border-rule-strong bg-white text-ink-800"
                    : "border-dashed border-rule bg-transparent text-ink-400 hover:text-ink-700"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-[2.5px] w-[18px] shrink-0 rounded-full bg-ink-950 ${
                    model.overallVisible ? "" : "opacity-40"
                  }`}
                />
                {marginLabel}
              </button>
            </li>
          ) : (
            <li className={`${LEGEND_ITEM} text-ink-500`}>
              No margin % in this range
            </li>
          )}
          {model.hasPartial && !model.marginLinesHidden ? (
            <li data-chart-partial-key="" className={LEGEND_ITEM}>
              <svg width="18" height="10" aria-hidden="true" className="shrink-0">
                <line
                  x1="0"
                  y1="5"
                  x2="18"
                  y2="5"
                  stroke={SERIES.marginLine}
                  strokeWidth="1.5"
                  strokeDasharray="3 2.5"
                />
                <circle
                  cx="9"
                  cy="5"
                  r="3"
                  fill={SERIES.paper}
                  stroke={SERIES.marginLine}
                  strokeWidth="1.5"
                />
              </svg>
              To date (partial)
            </li>
          ) : null}
        </ul>
        {model.categories.length > 0 ? (
          <ul
            aria-label="Category margin lines"
            className="flex flex-wrap items-center gap-1.5"
          >
            {model.categories.map((category) => (
              <li key={category.code}>
                <button
                  type="button"
                  data-category-toggle={category.code}
                  aria-pressed={category.visible}
                  aria-label={`Show or hide the ${category.label} (${category.code}) category margin line`}
                  title={`${category.label} (${category.code})`}
                  onClick={() => onToggle(category.code)}
                  onMouseEnter={() => onHighlight(category.code)}
                  onMouseLeave={() => onHighlight(null)}
                  onFocus={() => onHighlight(category.code)}
                  onBlur={() => onHighlight(null)}
                  className={`inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-caption transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
                    category.visible
                      ? "border-rule-strong bg-white text-ink-800"
                      : "border-dashed border-rule bg-transparent text-ink-400 hover:text-ink-700"
                  } ${
                    highlightedCategory === category.code
                      ? "border-ink-300"
                      : ""
                  }`}
                >
                  <span
                    className={category.visible ? "" : "opacity-40"}
                    aria-hidden="true"
                  >
                    {categorySwatch(category)}
                  </span>
                  <span className="font-semibold">{category.shortLabel}</span>
                  {category.label !== category.shortLabel ? (
                    <span
                      className={`hidden sm:inline ${
                        category.visible ? "text-ink-500" : "text-ink-400"
                      }`}
                    >
                      {category.label}
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

export function PurchaseOrderReportChart({
  report,
  currency,
  period = null,
  onPeriodChange,
  embedded = false,
  marginScopeLabel,
  initialVisibleCategories,
  initialOverallVisible = true,
}: PurchaseOrderReportChartProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const titleId = `chart-title-${uid}`;
  const captionId = `chart-caption-${uid}`;
  const descId = `chart-desc-${uid}`;
  const clipId = `chart-clip-${uid}`;
  const uncostedId = `chart-uncosted-${uid}`;
  const projectedAmountId = `chart-projected-amount-${uid}`;
  const projectedCapitalId = `chart-projected-capital-${uid}`;
  const projectedMarginPosId = `chart-projected-margin-pos-${uid}`;
  const projectedMarginNegId = `chart-projected-margin-neg-${uid}`;
  const overallScope = report.filter.category === "all";
  const resolvedMarginScopeLabel =
    marginScopeLabel ??
    (overallScope
      ? "Overall PO margin % (per period)"
      : `PO margin % — ${categoryScopeName(report)}`);

  const reducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  useIsomorphicLayoutEffect(() => {
    setMounted(true);
  }, []);
  const animate = mounted && !reducedMotion;

  const { width: measuredWidth, surfaceRef, attachSurface } = useMeasuredWidth();
  // Category margin lines start hidden; the overall PO margin % line starts
  // shown. Both are toggles in the legend. The state is the set staff showed.
  const [shownCategories, setShownCategories] = useState<string[]>(() => [
    ...(initialVisibleCategories ?? []),
  ]);
  const [overallVisible, setOverallVisible] = useState(initialOverallVisible);
  const [highlightedCategory, setHighlightedCategory] = useState<string | null>(
    null
  );
  const visibleKey = useMemo(
    () =>
      CHART_CATEGORY_ORDER.filter((code) =>
        shownCategories.includes(code)
      ).join(","),
    [shownCategories]
  );
  const visibleCodes = useMemo(
    () => (visibleKey === "" ? [] : visibleKey.split(",")),
    [visibleKey]
  );
  const model = useMemo(
    () => buildReportChart(report, visibleCodes, overallVisible),
    [report, visibleCodes, overallVisible]
  );
  const layout = useMemo(
    () => layoutReportChart(model, measuredWidth),
    [model, measuredWidth]
  );
  const activeHighlight =
    highlightedCategory !== null &&
    visibleCodes.includes(highlightedCategory)
      ? highlightedCategory
      : null;

  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [keyboardActive, setKeyboardActive] = useState(false);
  const [viewportScroll, setViewportScroll] = useState(0);

  const activeIndexRef = useRef<number | null>(null);
  const keyboardActiveRef = useRef(false);
  const touchPinnedRef = useRef(false);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const anchorRef = useRef<{ x: number; y: number } | null>(null);
  const frameRef = useRef<number | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  const tooltipMaxWidth = Math.max(
    1,
    Math.min(280, Math.max(1, measuredWidth) - 16)
  );
  const geometryRef = useRef({
    width: measuredWidth,
    height: layout.height,
    maxWidth: tooltipMaxWidth,
  });
  geometryRef.current = {
    width: measuredWidth,
    height: layout.height,
    maxWidth: tooltipMaxWidth,
  };

  const activeBucket =
    activeIndex === null ? null : model.buckets[activeIndex] ?? null;

  const cancelFrame = () => {
    if (frameRef.current === null) return;
    if (typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(frameRef.current);
    }
    frameRef.current = null;
  };

  const applyTooltipPosition = () => {
    const node = tooltipRef.current;
    const anchor = anchorRef.current;
    if (node === null || anchor === null) return;
    const geometry = geometryRef.current;
    const rect = node.getBoundingClientRect();
    const tipWidth =
      Number.isFinite(rect.width) && rect.width > 0
        ? rect.width
        : geometry.maxWidth;
    const tipHeight =
      Number.isFinite(rect.height) && rect.height > 0 ? rect.height : 0;
    const gap = 14;
    const edge = 8;
    let left = anchor.x + gap;
    if (left + tipWidth > geometry.width - edge) {
      left = anchor.x - gap - tipWidth;
    }
    left = Math.max(
      edge,
      Math.min(left, Math.max(edge, geometry.width - tipWidth - edge))
    );
    let top = anchor.y + gap;
    if (top + tipHeight > geometry.height - edge) {
      top = anchor.y - gap - tipHeight;
    }
    top = Math.max(
      edge,
      Math.min(top, Math.max(edge, geometry.height - tipHeight - edge))
    );
    node.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  };

  const schedulePosition = () => {
    if (frameRef.current !== null) return;
    if (typeof requestAnimationFrame !== "function") {
      applyTooltipPosition();
      return;
    }
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      applyTooltipPosition();
    });
  };

  const selectIndex = (index: number | null) => {
    if (activeIndexRef.current === index) return;
    activeIndexRef.current = index;
    setActiveIndex(index);
  };

  const setKeyboard = (next: boolean) => {
    if (keyboardActiveRef.current === next) return;
    keyboardActiveRef.current = next;
    setKeyboardActive(next);
  };

  const anchorAtBucket = (index: number): { x: number; y: number } | null => {
    const node = surfaceRef.current;
    const center = layout.centers[index];
    if (!Number.isFinite(center)) return null;
    const scrollLeft = node === null ? 0 : node.scrollLeft;
    return {
      x: center - scrollLeft,
      y: layout.plot.y + layout.plot.height / 2,
    };
  };

  const clearSelection = () => {
    cancelFrame();
    pointerRef.current = null;
    anchorRef.current = null;
    touchPinnedRef.current = false;
    selectIndex(null);
    setKeyboard(false);
  };

  useEffect(() => {
    cancelFrame();
    pointerRef.current = null;
    anchorRef.current = null;
    touchPinnedRef.current = false;
    activeIndexRef.current = null;
    keyboardActiveRef.current = false;
    setActiveIndex(null);
    setKeyboardActive(false);
  }, [model.dataKey]);

  useEffect(() => () => cancelFrame(), []);

  // A keyboard cursor that walks off the visible slice of a 120-bucket chart
  // must bring its bucket into view. This scroll is a layout operation, not an
  // animation: the marks do not replay and the table is untouched.
  useEffect(() => {
    if (!keyboardActive || activeIndex === null) return;
    const node = surfaceRef.current;
    if (node === null || node.clientWidth <= 0) return;
    const center = layout.centers[activeIndex];
    if (!Number.isFinite(center)) return;
    const leftEdge = center - layout.groupWidth;
    const rightEdge = center + layout.groupWidth;
    let next = node.scrollLeft;
    if (leftEdge < node.scrollLeft) {
      next = Math.max(0, leftEdge - 8);
    } else if (rightEdge > node.scrollLeft + node.clientWidth) {
      next = Math.max(0, rightEdge - node.clientWidth + 8);
    }
    if (next !== node.scrollLeft) {
      node.scrollLeft = next;
      setViewportScroll(next);
    }
  }, [activeIndex, keyboardActive, layout, surfaceRef]);

  // A width change moves every bucket centre. A stationary pointer must still
  // point at the bucket under it, not at the index that used to be there.
  // Scrolling is handled by the surface; the resize case is this effect's job.
  useEffect(() => {
    const pointer = pointerRef.current;
    if (pointer === null) return;
    const node = surfaceRef.current;
    if (node === null) return;
    selectIndex(nearestBucket(layout, pointer.x + node.scrollLeft));
  }, [layout, surfaceRef]);

  // Re-measure the card and re-anchor it whenever its content kind, the
  // bucket, the width or the scroll position changes. Pointer moves inside one
  // bucket never enter React state; they only update the transform via rAF.
  useIsomorphicLayoutEffect(() => {
    if (activeIndex === null) return;
    if (
      pointerRef.current === null ||
      keyboardActiveRef.current ||
      touchPinnedRef.current
    ) {
      const anchor = anchorAtBucket(activeIndex);
      if (anchor !== null) anchorRef.current = anchor;
    }
    applyTooltipPosition();
  }, [
    activeBucket,
    activeIndex,
    keyboardActive,
    layout,
    measuredWidth,
    viewportScroll,
  ]);

  // A touch tap leaves the card pinned until the user taps somewhere else.
  useEffect(() => {
    if (activeIndex === null) return;
    const handleOutside = (event: Event) => {
      if (!touchPinnedRef.current) return;
      const node = surfaceRef.current;
      const target = event.target;
      if (node !== null && target instanceof Node && node.contains(target)) {
        return;
      }
      clearSelection();
    };
    document.addEventListener("pointerdown", handleOutside);
    return () => document.removeEventListener("pointerdown", handleOutside);
  }, [activeIndex, surfaceRef]);

  const toggleCategory = (code: string) => {
    setShownCategories((current) =>
      current.includes(code)
        ? current.filter((entry) => entry !== code)
        : [...current, code]
    );
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    // A touch drag pans a long chart horizontally. Selecting while the finger
    // moves would fight the scroll, so a touch reads the value on touch-down
    // and leaves movement to the surface.
    if (event.pointerType === "touch") return;
    const node = event.currentTarget;
    const rect = node.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    pointerRef.current = { x, y };
    anchorRef.current = { x, y };
    touchPinnedRef.current = false;
    setKeyboard(false);
    const index = nearestBucket(layout, x + node.scrollLeft);
    if (index === null) {
      clearSelection();
      return;
    }
    selectIndex(index);
    schedulePosition();
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const node = event.currentTarget;
    const rect = node.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const index = nearestBucket(layout, x + node.scrollLeft);
    if (index === null) return;
    setKeyboard(false);
    if (event.pointerType === "touch") {
      touchPinnedRef.current = true;
      pointerRef.current = null;
      const anchor = anchorAtBucket(index);
      if (anchor !== null) anchorRef.current = anchor;
      selectIndex(index);
      schedulePosition();
      return;
    }
    touchPinnedRef.current = false;
    pointerRef.current = { x, y };
    anchorRef.current = { x, y };
    selectIndex(index);
    schedulePosition();
  };

  const handlePointerLeave = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    clearSelection();
  };

  const moveCursor = (target: "first" | "last" | "next" | "previous") => {
    if (model.buckets.length === 0) return;
    setKeyboard(true);
    pointerRef.current = null;
    touchPinnedRef.current = false;
    const current = activeIndexRef.current;
    let next: number;
    if (target === "first") {
      next = 0;
    } else if (target === "last") {
      next = model.buckets.length - 1;
    } else if (current === null) {
      next = target === "next" ? 0 : model.buckets.length - 1;
    } else {
      next =
        target === "next"
          ? Math.min(model.buckets.length - 1, current + 1)
          : Math.max(0, current - 1);
    }
    selectIndex(next);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<SVGSVGElement>) => {
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        moveCursor("next");
        break;
      case "ArrowLeft":
        event.preventDefault();
        moveCursor("previous");
        break;
      case "Home":
        event.preventDefault();
        moveCursor("first");
        break;
      case "End":
        event.preventDefault();
        moveCursor("last");
        break;
      case "Escape":
        clearSelection();
        break;
      default:
        break;
    }
  };

  const periodControl =
    embedded || onPeriodChange === undefined ? null : (
      <PurchaseOrderReportPeriodToggle
        period={period}
        onPeriodChange={onPeriodChange}
      />
    );

  if (currency === null) {
    const message = (
      <p className="max-w-3xl text-small leading-relaxed text-ink-600">
        {report.filter.currency} is not in this app's currency catalogue, so
        the money chart cannot be labelled honestly. The period table below
        still lists the server's exact figures.
      </p>
    );
    if (embedded) {
      return (
        <div
          className="min-w-0"
          data-report-chart=""
          data-report-chart-embedded=""
        >
          {message}
        </div>
      );
    }
    return (
      <Card className="min-w-0 p-5" data-report-chart="">
        <SectionHeading
          title="Performance"
          hint={chartViewHint(report.filter.bucket, period)}
        />
        {periodControl !== null ? (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {periodControl}
          </div>
        ) : null}
        {message}
      </Card>
    );
  }

  const current = report.currentProjection;
  // Everything explanatory lives behind one "How to read this chart"
  // disclosure; the surface keeps one summary line. Each note is conditional
  // on the chart actually drawing what it explains.
  const notes: string[] = [];
  if (model.projectionNote !== null) notes.push(model.projectionNote);
  if (
    model.projectedCount === 0 &&
    current.mode !== "none" &&
    current.status !== "available"
  ) {
    notes.push(`Basis: ${basisLine(current.basis, current.mode)}.`);
  }
  notes.push(
    `Money columns use the left axis of the upper panel; ${resolvedMarginScopeLabel} uses the lower margin panel's own left axis on the same periods.`
  );
  if (model.hasUncosted) {
    notes.push(
      "The hatch inside an amount column is uncosted. It is part of the amount, not an extra segment above it."
    );
  }
  if (model.projectedCount > 0) {
    notes.push(
      `Projected periods sit in the shaded area after the dashed divider: hatched, outlined and estimated from the current-period sample, with a dashed base line from the last actual period. They are never included in actual totals; ${resolvedMarginScopeLabel} and category lines cover actual periods only.`
    );
  }
  if (model.hasRemainder) {
    notes.push(
      "The current month's translucent stack is its projected remainder. It sits on the actual month-to-date bar and is never included in actual totals."
    );
  }
  if (model.projectedCount > 0 || model.hasRemainder) {
    notes.push(
      "Projected figures are estimates; the margin line shows actual periods only."
    );
  }
  if (model.hasPartial) {
    notes.push(
      "A period marked “to date” is partial or in progress: its margin point is hollow with a dashed connector."
    );
  }
  if (model.marginLinesHidden) {
    notes.push("Every margin % line is hidden; use the legend to show one.");
  } else if (model.percentScale === null) {
    notes.push(
      "No margin percentage is available in this range, so the margin panel is omitted."
    );
  } else {
    notes.push(
      "The margin scale covers complete actual periods only; a value outside it is pinned to the panel edge with an arrow and its true value."
    );
  }
  if (model.categories.length > 0) {
    notes.push(
      "Each line is named with its latest value on the right. Hover or focus a category to highlight its line; select it to hide or show the line."
    );
  }
  if (model.categoryFootnote !== null) notes.push(model.categoryFootnote);

  const description =
    `Grouped columns show amount, capital and margin on the upper money panel's left axis; the lower margin panel plots ${resolvedMarginScopeLabel} on its own left percentage axis, scaled to complete actual periods with partial periods hollow and dashed and out-of-range values clamped to the edge with their true value. ` +
    "The uncosted part of an amount is hatched inside that column. " +
    (model.projectedCount > 0
      ? "Projected periods after the dashed divider are estimates; a dashed base line continues from the last actual period's amount through each projected base amount, and they are never included in actual totals. The margin line shows actual periods only. "
      : "") +
    (model.hasRemainder
      ? "The current month's projected remainder is the translucent stack on its actual bar and is never included in actual totals. "
      : "") +
    (embedded
      ? "Use the Left and Right Arrow keys to inspect one period; the selected month section after this chart lists every exact value once it loads."
      : "Use the Left and Right Arrow keys to inspect one period; the period table after this chart lists every exact value.");

  const announcementBase =
    activeBucket === null || !keyboardActive
      ? ""
      : activeBucket.projected && activeBucket.projectedDetail !== null
        ? `Projected ${reportPeriodLabel(
            activeBucket.periodStart,
            model.bucket
          )}: amount low ${money(
            currency,
            activeBucket.projectedDetail.amountLowMinor
          )}, base ${money(
            currency,
            activeBucket.projectedDetail.amountBaseMinor
          )}, high ${money(
            currency,
            activeBucket.projectedDetail.amountHighMinor
          )}, capital ${money(
            currency,
            activeBucket.capitalMinor
          )}, projected margin ${money(
            currency,
            activeBucket.marginMinor
          )}, ${resolvedMarginScopeLabel} ${formatReportBps(
            activeBucket.marginBps
          )}, sample ${formatReportCount(
            activeBucket.projectedDetail.sampleSize
          )}, basis ${projectionSourceLabel(
            activeBucket.projectedDetail.source
          )}.`
        : `${reportPeriodLabel(activeBucket.periodStart, model.bucket)}: ${
            activeBucket.poCount ?? 0
          } purchase orders, amount ${money(
            currency,
            activeBucket.amountMinor
          )}, capital ${money(
            currency,
            activeBucket.capitalMinor
          )}, margin ${money(
            currency,
            activeBucket.marginMinor
          )}, ${resolvedMarginScopeLabel} ${formatReportBps(
            activeBucket.marginBps
          )}, coverage ${formatReportBps(activeBucket.coverageBps)}.`;
  const announcement =
    announcementBase === "" || activeBucket?.remainder == null
      ? announcementBase
      : `${announcementBase} Projected remainder low ${money(
          currency,
          activeBucket.remainder.low
        )}, base ${money(
          currency,
          activeBucket.remainder.base
        )}, high ${money(currency, activeBucket.remainder.high)}.`;

  const scopeSentence =
    resolvedMarginScopeLabel +
    (model.marginLinesHidden
      ? " is hidden; choose a line in the legend to show margin %."
      : model.percentScale === null
      ? " is unavailable in this range."
      : " is on the lower margin panel's left axis; the margin line shows actual periods only.");
  const periodLink = (
    <a
      href="#report-period-table"
      className="whitespace-nowrap text-small font-medium text-accent-700 underline decoration-accent-300 underline-offset-2 hover:text-accent-800"
    >
      {embedded
        ? "Selected month: every exact value"
        : "Period table: every exact value"}
    </a>
  );

  const content = (
    <>
      {embedded ? null : (
        <>
          <SectionHeading
            title="Performance"
            hint={chartViewHint(report.filter.bucket, period)}
          />
          {periodControl !== null ? (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {periodControl}
            </div>
          ) : null}
        </>
      )}
      <figure className="m-0">
        {embedded ? (
          <figcaption id={captionId} className="sr-only">
            {model.summary} {scopeSentence}
          </figcaption>
        ) : (
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <figcaption id={captionId} className="min-w-0 text-small text-ink-700">
              {model.summary}
              <span className="sr-only"> {scopeSentence}</span>
            </figcaption>
            {periodLink}
          </div>
        )}
        <ChartLegend
          model={model}
          marginLabel={resolvedMarginScopeLabel}
          onToggle={toggleCategory}
          onToggleOverall={() => setOverallVisible((current) => !current)}
          highlightedCategory={activeHighlight}
          onHighlight={setHighlightedCategory}
          forecast={
            embedded ? (
              <>
                <PurchaseOrderReportProjectionStatus report={report} hideLabel />
                {periodLink}
              </>
            ) : undefined
          }
        />
        <div className="relative">
          <div
            ref={attachSurface}
            data-chart-surface
            className="overflow-x-auto scroll-thin"
            style={{ touchAction: "pan-x pan-y" }}
            onPointerMove={handlePointerMove}
            onPointerDown={handlePointerDown}
            onPointerLeave={handlePointerLeave}
            onScroll={(event) => {
              const next = event.currentTarget.scrollLeft;
              setViewportScroll((current) => (current === next ? current : next));
              const pointer = pointerRef.current;
              if (pointer !== null) {
                selectIndex(nearestBucket(layout, pointer.x + next));
              }
            }}
          >
            <svg
              data-chart-svg
              width={layout.width}
              height={layout.height}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              role="img"
              tabIndex={0}
              aria-labelledby={`${titleId} ${captionId}`}
              aria-describedby={descId}
              onKeyDown={handleKeyDown}
              onFocus={() => {
                setKeyboard(true);
                pointerRef.current = null;
                touchPinnedRef.current = false;
                const next =
                  activeIndexRef.current ??
                  (model.buckets.length > 0 ? 0 : null);
                if (next !== null) {
                  selectIndex(next);
                  const anchor = anchorAtBucket(next);
                  if (anchor !== null) anchorRef.current = anchor;
                }
              }}
              onBlur={() => {
                clearSelection();
              }}
              className="block max-w-none rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-500"
            >
              <title id={titleId}>Purchase order performance chart</title>
              <desc id={descId}>{description}</desc>
              <defs>
                <clipPath id={clipId}>
                  <rect
                    x={layout.plot.x}
                    y={layout.plot.y}
                    width={layout.plot.width}
                    height={layout.plot.height}
                  />
                </clipPath>
                <pattern
                  id={uncostedId}
                  patternUnits="userSpaceOnUse"
                  width="6"
                  height="6"
                  patternTransform="rotate(45)"
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke={SERIES.paper}
                    strokeWidth="1.5"
                  />
                </pattern>
                <pattern
                  id={projectedAmountId}
                  patternUnits="userSpaceOnUse"
                  width="6"
                  height="6"
                  patternTransform="rotate(45)"
                >
                  <rect width="6" height="6" fill={SERIES.band} />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke={SERIES.amount}
                    strokeWidth="1.2"
                    opacity="0.55"
                  />
                </pattern>
                <pattern
                  id={projectedCapitalId}
                  patternUnits="userSpaceOnUse"
                  width="6"
                  height="6"
                  patternTransform="rotate(45)"
                >
                  <rect width="6" height="6" fill="#f6f4f0" />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke={SERIES.capital}
                    strokeWidth="1.2"
                    opacity="0.55"
                  />
                </pattern>
                <pattern
                  id={projectedMarginPosId}
                  patternUnits="userSpaceOnUse"
                  width="6"
                  height="6"
                  patternTransform="rotate(45)"
                >
                  <rect width="6" height="6" fill="#eef6f1" />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke={SERIES.marginPositive}
                    strokeWidth="1.2"
                    opacity="0.55"
                  />
                </pattern>
                <pattern
                  id={projectedMarginNegId}
                  patternUnits="userSpaceOnUse"
                  width="6"
                  height="6"
                  patternTransform="rotate(45)"
                >
                  <rect width="6" height="6" fill="#fbf0ef" />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke={SERIES.marginNegative}
                    strokeWidth="1.2"
                    opacity="0.55"
                  />
                </pattern>
              </defs>

              {/*
                Each panel has its own title row above its plot, aligned with
                the card's left edge like the legend above. The projected
                region is shaded once across both panels and named in the money
                title row, so the label never sits on a bar or a line.
              */}
              {layout.projectedRegion !== null ? (
                <g aria-hidden="true" data-chart-projected-region="">
                  <rect
                    x={layout.projectedRegion.x}
                    y={layout.plot.y}
                    width={layout.projectedRegion.width}
                    height={layout.plot.height}
                    fill={SERIES.projectedRegion}
                  />
                  <rect
                    x={layout.projectedRegion.x}
                    y={layout.marginPlot.y}
                    width={layout.projectedRegion.width}
                    height={layout.marginPlot.height}
                    fill={SERIES.projectedRegion}
                  />
                  {model.percentScale !== null ? (
                    <text
                      data-chart-projected-margin-note=""
                      x={dividerLabelX(layout, "Actual only")}
                      textAnchor={dividerLabelAnchor(layout, "Actual only")}
                      y={layout.marginPlot.y - 14}
                      fontSize={10.5}
                      fill={SERIES.axis}
                    >
                      Actual only
                    </text>
                  ) : null}
                </g>
              ) : null}

              <g aria-hidden="true" data-chart-panel-labels>
                <text
                  data-chart-panel-label="money"
                  x={0}
                  y={layout.plot.y - 14}
                  fontSize={11}
                  fontWeight={600}
                  fill={SERIES.title}
                >
                  Money · {currency.code}
                </text>
                <text
                  data-chart-panel-label="margin"
                  x={0}
                  y={layout.marginPlot.y - 14}
                  fontSize={11}
                  fontWeight={600}
                  fill={SERIES.title}
                >
                  {resolvedMarginScopeLabel === "Overall PO margin % (per period)"
                    ? "Margin % (per period)"
                    : resolvedMarginScopeLabel}
                </text>
              </g>

              <g aria-hidden="true" data-chart-axis="money">
                {layout.moneyTicks.map((tick) => (
                  <g key={tick.value}>
                    <line
                      x1={layout.plot.x}
                      x2={layout.plot.x + layout.plot.width}
                      y1={tick.y}
                      y2={tick.y}
                      stroke={tick.value === 0 ? SERIES.rule : SERIES.grid}
                      strokeWidth={tick.value === 0 ? 1 : 0.7}
                      vectorEffect="non-scaling-stroke"
                    />
                    <text
                      x={layout.plot.x - 8}
                      y={tick.y + 3.5}
                      textAnchor="end"
                      fontSize={10.5}
                      fill={SERIES.axis}
                      className="tnum"
                    >
                      {compactChartMoney(currency, tick.value)}
                    </text>
                  </g>
                ))}
              </g>

              {model.marginLinesHidden ? (
                <text
                  data-chart-margin-empty=""
                  x={
                    layout.marginPlot.x +
                    ((layout.dividerX ??
                      layout.marginPlot.x + layout.marginPlot.width) -
                      layout.marginPlot.x) /
                      2
                  }
                  y={layout.marginPlot.y + layout.marginPlot.height / 2 + 4}
                  textAnchor="middle"
                  fontSize={12}
                  fill={SERIES.axis}
                >
                  {measuredWidth < 640 ? (
                    <>
                      <tspan
                        x={
                          layout.marginPlot.x +
                          ((layout.dividerX ??
                            layout.marginPlot.x + layout.marginPlot.width) -
                            layout.marginPlot.x) /
                            2
                        }
                        dy="-0.6em"
                      >
                        Choose a line
                      </tspan>
                      <tspan
                        x={
                          layout.marginPlot.x +
                          ((layout.dividerX ??
                            layout.marginPlot.x + layout.marginPlot.width) -
                            layout.marginPlot.x) /
                            2
                        }
                        dy="1.3em"
                      >
                        to show margin %
                      </tspan>
                    </>
                  ) : (
                    "Choose a line to show margin %"
                  )}
                </text>
              ) : null}

              <g aria-hidden="true" data-chart-axis="percent">
                {layout.percentTicks.map((tick) => {
                  const crossesZero =
                    model.percentScale !== null &&
                    model.percentScale.min < 0 &&
                    model.percentScale.max > 0;
                  const zeroBaseline = tick.value === 0 && crossesZero;
                  return (
                    <g key={tick.value}>
                      <line
                        x1={layout.marginPlot.x}
                        x2={layout.marginPlot.x + layout.marginPlot.width}
                        y1={tick.y}
                        y2={tick.y}
                        stroke={zeroBaseline ? SERIES.rule : SERIES.grid}
                        strokeWidth={zeroBaseline ? 1.3 : 0.7}
                        vectorEffect="non-scaling-stroke"
                        data-chart-zero-baseline={
                          zeroBaseline ? "" : undefined
                        }
                      />
                      <text
                        x={layout.marginPlot.x - 8}
                        y={tick.y + 3.5}
                        textAnchor="end"
                        fontSize={10.5}
                        fill={SERIES.axis}
                        className="tnum"
                      >
                        {formatPercentTick(tick.value)}
                      </text>
                    </g>
                  );
                })}
              </g>

              <g
                key={model.dataKey}
                data-chart-marks
                data-chart-motion={animate ? "run" : "static"}
              >
                <g clipPath={`url(#${clipId})`}>
                  {layout.bandWhiskers.map((whisker, index) => (
                    <g
                      key={`range-${index}`}
                      data-chart-band
                      data-bucket-index={model.actualCount + index}
                      className={animate ? "report-chart-band-in" : undefined}
                    >
                      <line
                        x1={whisker.x}
                        x2={whisker.x}
                        y1={whisker.highY}
                        y2={whisker.lowY}
                        stroke={SERIES.bandEdge}
                        strokeWidth={1.2}
                        strokeDasharray="4 3"
                      />
                      <line
                        x1={whisker.x - 4}
                        x2={whisker.x + 4}
                        y1={whisker.highY}
                        y2={whisker.highY}
                        stroke={SERIES.bandEdge}
                        strokeWidth={1.2}
                      />
                      <line
                        x1={whisker.x - 4}
                        x2={whisker.x + 4}
                        y1={whisker.lowY}
                        y2={whisker.lowY}
                        stroke={SERIES.bandEdge}
                        strokeWidth={1.2}
                      />
                    </g>
                  ))}

                  {layout.remainderWhisker !== null ? (
                    <g
                      data-chart-remainder-band
                      className={animate ? "report-chart-band-in" : undefined}
                    >
                      <line
                        x1={layout.remainderWhisker.x}
                        x2={layout.remainderWhisker.x}
                        y1={layout.remainderWhisker.highY}
                        y2={layout.remainderWhisker.lowY}
                        stroke={SERIES.bandEdge}
                        strokeWidth={1.2}
                        strokeDasharray="4 3"
                      />
                      <line
                        x1={layout.remainderWhisker.x - 4}
                        x2={layout.remainderWhisker.x + 4}
                        y1={layout.remainderWhisker.highY}
                        y2={layout.remainderWhisker.highY}
                        stroke={SERIES.bandEdge}
                        strokeWidth={1.2}
                      />
                      <line
                        x1={layout.remainderWhisker.x - 4}
                        x2={layout.remainderWhisker.x + 4}
                        y1={layout.remainderWhisker.lowY}
                        y2={layout.remainderWhisker.lowY}
                        stroke={SERIES.bandEdge}
                        strokeWidth={1.2}
                      />
                    </g>
                  ) : null}

                  {layout.columns.map((column) => {
                    const bucket = model.buckets[column.index];
                    const projected = bucket.projected;
                    const marginPattern =
                      bucket.marginMinor < 0
                        ? projectedMarginNegId
                        : projectedMarginPosId;
                    const delay = Math.min(column.index * 10, 120);
                    const showBar = (height: number) => height > 0.2;
                    return (
                      <g
                        key={bucket.key}
                        data-chart-bucket
                        data-projected={projected ? "true" : "false"}
                        data-bucket-index={column.index}
                        data-amount={bucket.amountMinor}
                        data-capital={bucket.capitalMinor}
                        data-margin={bucket.marginMinor}
                        opacity={projected ? 0.85 : undefined}
                        className={
                          animate ? "report-chart-column-in" : undefined
                        }
                        style={
                          animate
                            ? {
                                animationDelay: `${delay}ms`,
                                transformOrigin: `0px ${layout.zeroY}px`,
                              }
                            : undefined
                        }
                      >
                        {showBar(column.amount.height) ? (
                          <rect
                            data-series="amount"
                            data-value={bucket.amountMinor}
                            data-negative={column.amount.negative ? "true" : "false"}
                            x={column.amount.x}
                            y={column.amount.y}
                            width={column.amount.width}
                            height={column.amount.height}
                            rx={column.amount.width > 6 ? 1.5 : 0}
                            fill={
                              projected
                                ? `url(#${projectedAmountId})`
                                : SERIES.amount
                            }
                            stroke={projected ? SERIES.amount : undefined}
                            strokeWidth={projected ? 1 : undefined}
                            strokeDasharray={projected ? "3 2" : undefined}
                          />
                        ) : null}
                        {column.uncosted !== null ? (
                          <rect
                            data-chart-uncosted
                            x={column.uncosted.x}
                            y={column.uncosted.y}
                            width={column.uncosted.width}
                            height={column.uncosted.height}
                            fill={`url(#${uncostedId})`}
                          />
                        ) : null}
                        {showBar(column.capital.height) ? (
                          <rect
                            data-series="capital"
                            data-value={bucket.capitalMinor}
                            data-negative={column.capital.negative ? "true" : "false"}
                            x={column.capital.x}
                            y={column.capital.y}
                            width={column.capital.width}
                            height={column.capital.height}
                            rx={column.capital.width > 6 ? 1.5 : 0}
                            fill={
                              projected
                                ? `url(#${projectedCapitalId})`
                                : SERIES.capital
                            }
                            stroke={projected ? SERIES.capital : undefined}
                            strokeWidth={projected ? 1 : undefined}
                            strokeDasharray={projected ? "3 2" : undefined}
                          />
                        ) : null}
                        {showBar(column.margin.height) ? (
                          <rect
                            data-series="margin"
                            data-value={bucket.marginMinor}
                            data-negative={column.margin.negative ? "true" : "false"}
                            x={column.margin.x}
                            y={column.margin.y}
                            width={column.margin.width}
                            height={column.margin.height}
                            rx={column.margin.width > 6 ? 1.5 : 0}
                            fill={
                              projected
                                ? `url(#${marginPattern})`
                                : column.margin.negative
                                  ? SERIES.marginNegative
                                  : SERIES.marginPositive
                            }
                            stroke={
                              projected
                                ? column.margin.negative
                                  ? SERIES.marginNegative
                                  : SERIES.marginPositive
                                : undefined
                            }
                            strokeWidth={projected ? 1 : undefined}
                            strokeDasharray={projected ? "3 2" : undefined}
                          />
                        ) : null}
                        {column.remainder !== null && bucket.remainder !== null ? (
                          <g
                            data-chart-remainder=""
                            data-remainder-low={bucket.remainder.low}
                            data-remainder-base={bucket.remainder.base}
                            data-remainder-high={bucket.remainder.high}
                            data-remainder-capital={bucket.remainder.capital}
                            data-remainder-margin={bucket.remainder.margin}
                            opacity={0.8}
                          >
                            {showBar(column.remainder.amount.height) ? (
                              <rect
                                data-series-remainder="amount"
                                x={column.remainder.amount.x}
                                y={column.remainder.amount.y}
                                width={column.remainder.amount.width}
                                height={column.remainder.amount.height}
                                rx={column.remainder.amount.width > 6 ? 1.5 : 0}
                                fill={`url(#${projectedAmountId})`}
                                stroke={SERIES.amount}
                                strokeWidth={1}
                                strokeDasharray="3 2"
                              />
                            ) : null}
                            {showBar(column.remainder.capital.height) ? (
                              <rect
                                data-series-remainder="capital"
                                x={column.remainder.capital.x}
                                y={column.remainder.capital.y}
                                width={column.remainder.capital.width}
                                height={column.remainder.capital.height}
                                rx={column.remainder.capital.width > 6 ? 1.5 : 0}
                                fill={`url(#${projectedCapitalId})`}
                                stroke={SERIES.capital}
                                strokeWidth={1}
                                strokeDasharray="3 2"
                              />
                            ) : null}
                            {showBar(column.remainder.margin.height) ? (
                              <rect
                                data-series-remainder="margin"
                                x={column.remainder.margin.x}
                                y={column.remainder.margin.y}
                                width={column.remainder.margin.width}
                                height={column.remainder.margin.height}
                                rx={column.remainder.margin.width > 6 ? 1.5 : 0}
                                fill={`url(#${
                                  bucket.remainder.margin < 0
                                    ? projectedMarginNegId
                                    : projectedMarginPosId
                                })`}
                                stroke={
                                  bucket.remainder.margin < 0
                                    ? SERIES.marginNegative
                                    : SERIES.marginPositive
                                }
                                strokeWidth={1}
                                strokeDasharray="3 2"
                              />
                            ) : null}
                          </g>
                        ) : null}
                      </g>
                    );
                  })}

                  {layout.projectionPath !== null ? (
                    <path
                      data-chart-projection-line=""
                      d={layout.projectionPath}
                      fill="none"
                      stroke={SERIES.projection}
                      strokeWidth={1.8}
                      strokeDasharray="5 4"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      className={
                        animate ? "report-chart-line-in" : undefined
                      }
                    />
                  ) : null}
                </g>

                <g data-chart-margin-marks>
                  <g
                    data-chart-margin-series="overall"
                    opacity={activeHighlight !== null ? "0.6" : "1"}
                  >
                    {layout.marginPath !== null ? (
                      <path
                        d={layout.marginPath}
                        fill="none"
                        stroke={SERIES.paper}
                        strokeWidth={5}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    ) : null}
                    {layout.marginDashedPath !== null ? (
                      <path
                        d={layout.marginDashedPath}
                        fill="none"
                        stroke={SERIES.paper}
                        strokeWidth={5}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        strokeDasharray="5 4"
                      />
                    ) : null}
                    {layout.marginPath !== null ? (
                      <path
                        data-chart-margin-line
                        d={layout.marginPath}
                        fill="none"
                        stroke={SERIES.marginLine}
                        strokeWidth={2.5}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        pathLength={1}
                        className={
                          animate ? "report-chart-line-in" : undefined
                        }
                      />
                    ) : null}
                    {layout.marginDashedPath !== null ? (
                      <path
                        data-chart-margin-dash=""
                        d={layout.marginDashedPath}
                        fill="none"
                        stroke={SERIES.marginLine}
                        strokeWidth={2.5}
                        strokeDasharray="5 4"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    ) : null}
                    {layout.marginPoints.map((point) => (
                      <circle
                        key={point.index}
                        data-chart-margin-point
                        data-bucket-index={point.index}
                        cx={point.x}
                        cy={point.y}
                        r={3}
                        fill={point.partial ? SERIES.paper : SERIES.marginLine}
                        stroke={
                          point.partial ? SERIES.marginLine : SERIES.paper
                        }
                        strokeWidth={1.5}
                      />
                    ))}
                    {layout.marginPoints
                      .filter((point) => point.clamped !== null)
                      .map((point) => (
                        <path
                          key={`arrow-${point.index}`}
                          data-chart-clamp-arrow="overall"
                          data-clamp-direction={point.clamped!}
                          d={clampArrowPath(point.x, point.y, point.clamped!)}
                          fill={SERIES.marginLine}
                          stroke={SERIES.paper}
                          strokeWidth={1.2}
                          strokeLinejoin="round"
                        />
                      ))}
                  </g>

                  {layout.categoryLines.map((line) => {
                    const category = model.categories.find(
                      (entry) => entry.code === line.code
                    );
                    if (category === undefined) return null;
                    const opacity =
                      activeHighlight === null || activeHighlight === line.code
                        ? "1"
                        : "0.25";
                    const dash = line.dash === "0" ? undefined : line.dash;
                    const partialDash =
                      line.dash === "0" ? "5 4" : line.dash;
                    return (
                      <g
                        key={line.code}
                        data-category-series={line.code}
                        opacity={opacity}
                      >
                        {line.path !== null ? (
                          <path
                            d={line.path}
                            fill="none"
                            stroke={SERIES.paper}
                            strokeWidth={5}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                        ) : null}
                        {line.dashedPath !== null ? (
                          <path
                            d={line.dashedPath}
                            fill="none"
                            stroke={SERIES.paper}
                            strokeWidth={5}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            strokeDasharray={partialDash}
                          />
                        ) : null}
                        {line.path !== null ? (
                          <path
                            data-category-line={line.code}
                            data-category-path={line.code}
                            d={line.path}
                            fill="none"
                            stroke={line.color}
                            strokeWidth={2}
                            strokeDasharray={dash}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                        ) : null}
                        {line.dashedPath !== null ? (
                          <path
                            {...(line.path === null
                              ? { "data-category-line": line.code }
                              : {})}
                            data-category-dash={line.code}
                            d={line.dashedPath}
                            fill="none"
                            stroke={line.color}
                            strokeWidth={2}
                            strokeDasharray={partialDash}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                        ) : null}
                        {line.points.map((point) => (
                          <circle
                            key={point.index}
                            data-category-point={line.code}
                            data-bucket-index={point.index}
                            cx={point.x}
                            cy={point.y}
                            r={3}
                            fill={point.partial ? SERIES.paper : line.color}
                            stroke={point.partial ? line.color : SERIES.paper}
                            strokeWidth={1.5}
                          />
                        ))}
                        {line.points
                          .filter((point) => point.clamped !== null)
                          .map((point) => (
                            <path
                              key={`arrow-${point.index}`}
                              data-chart-clamp-arrow={line.code}
                              data-clamp-direction={point.clamped!}
                              d={clampArrowPath(
                                point.x,
                                point.y,
                                point.clamped!
                              )}
                              fill={line.color}
                              stroke={SERIES.paper}
                              strokeWidth={1.2}
                              strokeLinejoin="round"
                            />
                          ))}
                      </g>
                    );
                  })}

                  {layout.clampedLabels.map((label) => {
                    const color =
                      label.code === null
                        ? SERIES.marginLine
                        : (model.categories.find(
                            (entry) => entry.code === label.code
                          )?.color ?? SERIES.axis);
                    const opacity =
                      activeHighlight === null
                        ? "1"
                        : label.kind === "overall"
                          ? "0.6"
                          : label.code === activeHighlight
                            ? "1"
                            : "0.25";
                    return (
                      <text
                        key={`${label.key}-${label.index}`}
                        data-chart-clamped-label={label.key}
                        data-clamp-direction={label.direction}
                        x={label.x}
                        y={label.y}
                        textAnchor={label.anchor}
                        fontSize={10}
                        fontWeight={600}
                        fill={color}
                        stroke={SERIES.paper}
                        strokeWidth={3}
                        paintOrder="stroke"
                        className="tnum"
                        opacity={opacity}
                      >
                        {label.text}
                      </text>
                    );
                  })}

                  {layout.labels.map((label) => {
                    const color =
                      label.code === null
                        ? SERIES.marginLine
                        : (model.categories.find(
                            (entry) => entry.code === label.code
                          )?.color ?? SERIES.axis);
                    const opacity =
                      activeHighlight === null
                        ? "1"
                        : label.kind === "overall"
                          ? "0.6"
                          : label.code === activeHighlight
                            ? "1"
                            : "0.25";
                    const labelAttrs: Record<string, string | undefined> =
                      label.kind === "overall"
                        ? { "data-chart-latest-margin": "" }
                        : { "data-category-label": label.code ?? undefined };
                    return (
                      <g
                        key={`${label.kind}-${label.code ?? "overall"}-${label.index}`}
                        opacity={opacity}
                      >
                        {label.leader !== null ? (
                          <line
                            data-chart-label-leader={label.code ?? "overall"}
                            x1={label.leader.x1}
                            y1={label.leader.y1}
                            x2={label.leader.x2}
                            y2={label.leader.y2}
                            stroke={color}
                            strokeWidth={1}
                            strokeOpacity={0.45}
                            strokeDasharray="2 2"
                          />
                        ) : null}
                        <text
                          {...labelAttrs}
                          x={label.x}
                          y={label.y}
                          textAnchor={label.anchor}
                          fontSize={11}
                          fontWeight={600}
                          fill={color}
                          className="tnum"
                        >
                          {label.text}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </g>

              {activeIndex !== null && layout.centers[activeIndex] !== undefined ? (
                <g data-chart-hover aria-hidden="true">
                  <rect
                    data-chart-hover-band
                    x={layout.centers[activeIndex] - layout.groupWidth / 2}
                    y={layout.plot.y}
                    width={layout.groupWidth}
                    height={
                      layout.marginPlot.y +
                      layout.marginPlot.height -
                      layout.plot.y
                    }
                    fill="#1c1b19"
                    fillOpacity={0.05}
                  />
                  <line
                    x1={layout.centers[activeIndex]}
                    x2={layout.centers[activeIndex]}
                    y1={layout.plot.y}
                    y2={layout.marginPlot.y + layout.marginPlot.height}
                    stroke="#1c1b19"
                    strokeOpacity={0.22}
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                </g>
              ) : null}

              {layout.dividerX !== null ? (
                <g aria-hidden="true">
                  <line
                    data-chart-divider
                    x1={layout.dividerX}
                    x2={layout.dividerX}
                    y1={layout.plot.y - 8}
                    y2={layout.marginPlot.y + layout.marginPlot.height}
                    stroke={SERIES.accent}
                    strokeOpacity={0.55}
                    strokeWidth={1.2}
                    strokeDasharray="4 4"
                  />
                  <text
                    data-chart-divider-label
                    x={dividerLabelX(layout, "Projected")}
                    textAnchor={dividerLabelAnchor(layout, "Projected")}
                    y={layout.plot.y - 14}
                    fontSize={11}
                    fontWeight={600}
                    fill={SERIES.accent}
                  >
                    Projected
                  </text>
                </g>
              ) : null}

              <g aria-hidden="true" data-chart-axis="x">
                {layout.xLabels.map((label) => (
                  <text
                    key={label.index}
                    x={label.x}
                    y={layout.marginPlot.y + layout.marginPlot.height + 18}
                    textAnchor={label.anchor}
                    fontSize={10.5}
                    fontWeight={label.partial ? 600 : undefined}
                    fill={label.projected ? SERIES.accent : SERIES.axis}
                    className="tnum"
                  >
                    {label.label}
                  </text>
                ))}
              </g>
              <g aria-hidden="true" data-chart-partial-marks>
                {layout.xLabels
                  .filter((label) => label.partial)
                  .map((label) => (
                    <text
                      key={`partial-${label.index}`}
                      data-chart-partial={model.buckets[label.index].key}
                      x={label.x}
                      y={layout.marginPlot.y + layout.marginPlot.height + 31}
                      textAnchor={label.anchor}
                      fontSize={9.5}
                      fill={SERIES.axis}
                    >
                      to date
                    </text>
                  ))}
              </g>
            </svg>
          </div>
          {activeBucket !== null && activeIndex !== null ? (
            <ChartTooltip
              bucket={activeBucket}
              bucketIndex={activeIndex}
              model={model}
              current={current}
              currency={currency}
              tooltipRef={tooltipRef}
              maxWidth={tooltipMaxWidth}
            />
          ) : null}
        </div>
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
        <details
          data-report-chart-details=""
          className="mt-3 border-t border-rule pt-2"
        >
          <summary className="w-fit cursor-pointer select-none py-1 text-small font-medium text-ink-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40">
            How to read this chart
          </summary>
          <div className="mt-2 grid gap-3">
            <ul className="grid max-w-4xl list-disc gap-1 pl-4 text-caption leading-relaxed text-ink-600 marker:text-ink-300">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
            {embedded ? (
              <PurchaseOrderReportProjectionSummary
                report={report}
                currency={currency}
                plain
              />
            ) : null}
          </div>
        </details>
      </figure>
      {embedded ? null : (
        <PurchaseOrderReportProjectionSummary
          report={report}
          currency={currency}
        />
      )}
    </>
  );

  if (embedded) {
    return (
      <div
        className="min-w-0"
        data-report-chart=""
        data-report-chart-embedded=""
      >
        {content}
      </div>
    );
  }
  return (
    <Card className="min-w-0 p-5" data-report-chart="">
      {content}
    </Card>
  );
}
