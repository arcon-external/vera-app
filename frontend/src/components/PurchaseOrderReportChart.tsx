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
// - margin % is a straight line on its own right-hand percentage axis, and a
//   null is a gap, never 0%;
// - projected buckets are hatched, outlined, behind a labelled divider and in
//   a low-high amount band (never a fake margin band); the margin % line and
//   category lines stay on actual periods;
// - the table is the keyboard/screen-reader path, and the chart adds one
//   focus cursor rather than one tab stop per period.

import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from "react";
import {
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

function useMeasuredWidth(): {
  width: number;
  surfaceRef: RefObject<HTMLDivElement | null>;
} {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(960);
  useIsomorphicLayoutEffect(() => {
    const node = surfaceRef.current;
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
    return () => observer.disconnect();
  }, []);
  return { width, surfaceRef };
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
  model,
  current,
  currency,
  tooltipRef,
  maxWidth,
}: {
  bucket: ReportChartBucket;
  model: ReportChartModel;
  current: PurchaseOrderReportCurrentProjection;
  currency: CurrencyInfo;
  tooltipRef: RefObject<HTMLDivElement | null>;
  maxWidth: number;
}) {
  const projected = bucket.projected;
  const remainder = bucket.remainder;
  const rows: Array<{ label: string; value: string; negative?: boolean }> =
    projected && bucket.projectedDetail !== null
      ? [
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
        ]
      : [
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
          { label: "PO margin %", value: formatReportBps(bucket.marginBps) },
          { label: "Coverage", value: formatReportBps(bucket.coverageBps) },
        ];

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
            key={row.label}
            className="flex items-baseline justify-between gap-3"
          >
            <dt className="text-ink-300">{row.label}</dt>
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

function ChartLegend({
  model,
  marginLabel,
  onToggle,
}: {
  model: ReportChartModel;
  marginLabel: string;
  onToggle: (code: string) => void;
}) {
  const items = [
    { label: "Amount", color: SERIES.amount },
    { label: "Capital", color: SERIES.capital },
    { label: "Margin", color: SERIES.marginPositive },
  ];
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="text-micro font-medium uppercase tracking-[0.12em] text-ink-500">
        Key
      </span>
      <ul aria-label="Chart legend" className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {items.map((item) => (
          <li key={item.label} className="inline-flex items-center gap-1.5 text-caption text-ink-600">
            <LegendSwatch color={item.color} />
            {item.label}
          </li>
        ))}
        {model.hasNegativeMargin ? (
          <li className="inline-flex items-center gap-1.5 text-caption text-ink-600">
            <LegendSwatch color={SERIES.marginNegative} />
            Negative margin
          </li>
        ) : null}
        {model.hasUncosted ? (
          <li className="inline-flex items-center gap-1.5 text-caption text-ink-600">
            <LegendSwatch color={SERIES.amount} hatched />
            Uncosted
          </li>
        ) : null}
        {model.projectedCount > 0 || model.hasRemainder ? (
          <li className="inline-flex items-center gap-1.5 text-caption text-ink-600">
            <LegendSwatch color={SERIES.accent} hatched outlined />
            Projected
          </li>
        ) : null}
        {model.projectedCount > 0 || model.hasRemainder ? (
          <li className="inline-flex items-center gap-1.5 text-caption text-ink-600">
            <span
              aria-hidden="true"
              className="relative inline-block h-3 w-3.5 shrink-0"
            >
              <svg width="14" height="12" aria-hidden="true">
                <line x1="7" y1="1" x2="7" y2="11" stroke={SERIES.bandEdge} strokeWidth="1.2" strokeDasharray="3 2" />
                <line x1="3" y1="1" x2="11" y2="1" stroke={SERIES.bandEdge} strokeWidth="1.2" />
                <line x1="3" y1="11" x2="11" y2="11" stroke={SERIES.bandEdge} strokeWidth="1.2" />
              </svg>
            </span>
            Low-high range
          </li>
        ) : null}
        {model.projectedCount > 0 ? (
          <li className="inline-flex items-center gap-1.5 text-caption text-ink-600">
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
        {model.percentScale !== null ? (
          <li className="inline-flex items-center gap-1.5 text-caption text-ink-600">
            <span aria-hidden="true" className="inline-block h-0.5 w-5 shrink-0 bg-ink-950" />
            {marginLabel}
          </li>
        ) : null}
      </ul>
      {model.categories.length > 0 ? (
        <ul
          aria-label="Category margin lines"
          className="flex flex-wrap items-center gap-x-2 gap-y-1.5"
        >
          <li className="mr-1 text-caption text-ink-500">Category margin %</li>
          {model.categories.map((category) => (
            <li key={category.code}>
              <button
                type="button"
                data-category-toggle={category.code}
                aria-pressed={category.visible}
                aria-label={`Show or hide the ${category.label} (${category.code}) category margin line`}
                onClick={() => onToggle(category.code)}
                className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-caption transition-colors ${
                  category.visible
                    ? "border-accent-300 bg-accent-50 text-accent-800"
                    : "border-rule bg-white text-ink-600 hover:border-ink-300 hover:text-ink-900"
                }`}
              >
                {categorySwatch(category)}
                {category.label} ({category.code})
              </button>
            </li>
          ))}
        </ul>
      ) : null}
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

  const { width: measuredWidth, surfaceRef } = useMeasuredWidth();
  const [visibleCategories, setVisibleCategories] = useState<string[]>([]);
  const visibleKey = useMemo(
    () => [...visibleCategories].sort().join(","),
    [visibleCategories]
  );
  const visibleCodes = useMemo(
    () => (visibleKey === "" ? [] : visibleKey.split(",")),
    [visibleKey]
  );
  const model = useMemo(
    () => buildReportChart(report, visibleCodes),
    [report, visibleCodes]
  );
  const layout = useMemo(
    () => layoutReportChart(model, measuredWidth),
    [model, measuredWidth]
  );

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
    setVisibleCategories((current) =>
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
  const notes: string[] = [];
  if (model.projectionNote !== null) notes.push(model.projectionNote);
  if (
    model.projectedCount === 0 &&
    current.mode !== "none" &&
    current.status !== "available"
  ) {
    notes.push(`Basis: ${basisLine(current.basis, current.mode)}.`);
  }
  if (model.projectedCount > 0) {
    notes.push(
      `Projected periods follow the dashed divider: hatched, outlined and estimated from the current-period sample. A dashed base line continues from the last actual period through each projected base amount. They are never included in actual totals; ${resolvedMarginScopeLabel} and category lines cover actual periods only.`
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
  if (model.hasUncosted) {
    notes.push(
      "The hatched part of an amount column is uncosted. It is part of the amount, not an extra segment above it."
    );
  }
  if (model.hasPartial) {
    notes.push("A dot under the axis marks a partial or in-progress period.");
  }
  if (model.percentScale === null) {
    notes.push(
      "No margin percentage is available in this range, so the right axis is omitted."
    );
  }
  if (model.categoryFootnote !== null) notes.push(model.categoryFootnote);

  const description =
    `Grouped columns show amount, capital and margin on the left money axis; the line shows ${resolvedMarginScopeLabel} on the right axis. ` +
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

  const lastMarginPoint = layout.marginPoints.at(-1);
  const latestBucket =
    lastMarginPoint === undefined ? null : model.buckets[lastMarginPoint.index];
  const latestLabel = latestBucket?.marginBps ?? null;
  const latestLabelText =
    latestLabel === null ? "" : `PO margin % ${formatReportBps(latestLabel)}`;
  const latestLabelWidth = latestLabelText.length * 6.2;
  const latestAnchorEnd =
    lastMarginPoint !== undefined &&
    lastMarginPoint.x + 6 + latestLabelWidth > layout.plot.x + layout.plot.width;
  const rightAxisName = overallScope
    ? "Overall PO margin %"
    : "PO margin %";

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
        <figcaption
          id={captionId}
          className={
            embedded
              ? "sr-only"
              : "max-w-4xl text-small leading-relaxed text-ink-600"
          }
        >
          <span className="block">{model.summary}</span>
          <span className="block">
            {resolvedMarginScopeLabel}
            {model.percentScale === null
              ? " is unavailable in this range."
              : " is on the right axis; the margin line shows actual periods only."}
          </span>
          {embedded ? null : (
            <span className="mt-1 block text-caption text-ink-500">
              Money columns use the left axis; {resolvedMarginScopeLabel} uses
              the right. The hatch inside an amount column is uncosted, outlined
              and hatched periods are projected, the dashed base line connects
              the projected base from the last actual period, and the dashed
              divider separates them from actuals.
            </span>
          )}
        </figcaption>
        <ChartLegend
          model={model}
          marginLabel={resolvedMarginScopeLabel}
          onToggle={toggleCategory}
        />
        {embedded ? (
          <PurchaseOrderReportProjectionStatus report={report} />
        ) : null}
        <div className="mb-1 flex items-baseline justify-between gap-3 text-caption text-ink-600">
          <span>
            <span className="font-medium text-ink-700">Money</span> ·{" "}
            {currency.code}
          </span>
          <span>
            <span className="font-medium text-ink-700">{rightAxisName}</span>
            {model.percentScale === null ? " unavailable" : " · right axis"}
          </span>
        </div>
        <div className="relative">
          <div
            ref={surfaceRef}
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

              <g aria-hidden="true" data-chart-axis="percent">
                {layout.percentTicks.map((tick) => (
                  <g key={tick.value}>
                    <line
                      x1={layout.plot.x + layout.plot.width}
                      x2={layout.plot.x + layout.plot.width + 4}
                      y1={tick.y}
                      y2={tick.y}
                      stroke={SERIES.grid}
                      strokeWidth={0.8}
                      vectorEffect="non-scaling-stroke"
                    />
                    <text
                      x={layout.plot.x + layout.plot.width + 8}
                      y={tick.y + 3.5}
                      fontSize={10.5}
                      fill={SERIES.axis}
                      className="tnum"
                    >
                      {formatPercentTick(tick.value)}
                    </text>
                  </g>
                ))}
              </g>

              <g clipPath={`url(#${clipId})`}>
                <g
                  key={model.dataKey}
                  data-chart-marks
                  data-chart-motion={animate ? "run" : "static"}
                >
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

                  {layout.categoryPaths.map((line) => {
                    const category = model.categories.find(
                      (entry) => entry.code === line.code
                    );
                    if (category === undefined) return null;
                    return (
                      <path
                        key={line.code}
                        data-category-line={line.code}
                        d={line.path}
                        fill="none"
                        stroke={category.color}
                        strokeWidth={1.4}
                        strokeDasharray={
                          category.dash === "0" ? undefined : category.dash
                        }
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    );
                  })}

                  {layout.marginPath !== null ? (
                    <g>
                      <path
                        data-chart-margin-line
                        d={layout.marginPath}
                        fill="none"
                        stroke={SERIES.marginLine}
                        strokeWidth={2.1}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        pathLength={1}
                        className={
                          animate ? "report-chart-line-in" : undefined
                        }
                      />
                      {layout.marginPoints.map((point) => (
                        <circle
                          key={point.index}
                          data-chart-margin-point
                          cx={point.x}
                          cy={point.y}
                          r={2.3}
                          fill={SERIES.paper}
                          stroke={SERIES.marginLine}
                          strokeWidth={1.4}
                        />
                      ))}
                      {lastMarginPoint !== undefined && latestLabel !== null ? (
                        <text
                          data-chart-latest-margin
                          x={
                            latestAnchorEnd
                              ? lastMarginPoint.x - 6
                              : lastMarginPoint.x + 6
                          }
                          y={Math.max(
                            layout.plot.y + 10,
                            Math.min(
                              layout.plot.y + layout.plot.height - 6,
                              lastMarginPoint.y - 6
                            )
                          )}
                          textAnchor={latestAnchorEnd ? "end" : "start"}
                          fontSize={10.5}
                          fontWeight={600}
                          fill={SERIES.marginLine}
                          stroke={SERIES.paper}
                          strokeWidth={3}
                          paintOrder="stroke"
                          className="tnum"
                        >
                          {latestLabelText}
                        </text>
                      ) : null}
                    </g>
                  ) : null}
                </g>

                {activeIndex !== null && layout.centers[activeIndex] !== undefined ? (
                  <g data-chart-hover aria-hidden="true">
                    <rect
                      data-chart-hover-band
                      x={layout.centers[activeIndex] - layout.groupWidth / 2}
                      y={layout.plot.y}
                      width={layout.groupWidth}
                      height={layout.plot.height}
                      fill="#1c1b19"
                      fillOpacity={0.05}
                    />
                    <line
                      x1={layout.centers[activeIndex]}
                      x2={layout.centers[activeIndex]}
                      y1={layout.plot.y}
                      y2={layout.plot.y + layout.plot.height}
                      stroke="#1c1b19"
                      strokeOpacity={0.22}
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                  </g>
                ) : null}
              </g>

              {layout.dividerX !== null ? (
                <g aria-hidden="true">
                  <line
                    data-chart-divider
                    x1={layout.dividerX}
                    x2={layout.dividerX}
                    y1={layout.plot.y}
                    y2={layout.plot.y + layout.plot.height}
                    stroke={SERIES.accent}
                    strokeOpacity={0.55}
                    strokeWidth={1.2}
                    strokeDasharray="4 4"
                  />
                  <text
                    data-chart-divider-label
                    x={layout.dividerX + 6}
                    y={layout.plot.y + 12}
                    fontSize={10.5}
                    fontWeight={600}
                    fill={SERIES.accent}
                    stroke={SERIES.paper}
                    strokeWidth={3}
                    paintOrder="stroke"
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
                    y={layout.plot.y + layout.plot.height + 16}
                    textAnchor={label.anchor}
                    fontSize={10.5}
                    fill={SERIES.axis}
                    className="tnum"
                  >
                    {label.label}
                  </text>
                ))}
                {model.buckets.map((bucket, index) =>
                  bucket.partial || bucket.inProgress ? (
                    <circle
                      key={`partial-${bucket.key}`}
                      data-chart-partial={bucket.key}
                      cx={layout.centers[index]}
                      cy={layout.plot.y + layout.plot.height + 5}
                      r={2}
                      fill={SERIES.accent}
                    />
                  ) : null
                )}
              </g>
            </svg>
          </div>
          {activeBucket !== null ? (
            <ChartTooltip
              bucket={activeBucket}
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
        <div className="mt-3">
          <a
            href="#report-period-table"
            className="text-small font-medium text-accent-700 underline decoration-accent-300 underline-offset-2 hover:text-accent-800"
          >
            {embedded
              ? "Selected month: every exact value"
              : "Period table: every exact value"}
          </a>
        </div>
        {embedded ? (
          <details
            data-report-chart-details=""
            className="mt-3 border-t border-rule pt-3"
          >
            <summary className="w-fit cursor-pointer select-none py-1 text-small font-medium text-ink-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40">
              Method and chart details
            </summary>
            <div className="mt-2 grid gap-2">
              <p className="max-w-4xl text-caption leading-relaxed text-ink-500">
                Money columns use the left axis; {resolvedMarginScopeLabel} uses
                the right when available. The hatch inside an amount column is
                uncosted; outlined and hatched periods after the dashed divider
                are projected, and the dashed base line connects them from the
                last actual period. A dot under the axis marks a partial or
                in-progress period. The right axis is omitted when no margin
                percentage is available in this range.
              </p>
              {notes.length > 0 ? (
                <ul className="grid gap-1 text-caption leading-relaxed text-ink-500">
                  {notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              ) : null}
              <PurchaseOrderReportProjectionSummary
                report={report}
                currency={currency}
                plain
              />
            </div>
          </details>
        ) : notes.length > 0 ? (
          <ul className="mt-2 grid gap-1 text-caption leading-relaxed text-ink-500">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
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
