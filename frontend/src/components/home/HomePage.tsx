import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { CurrencyInfo } from "../../format";
import { formatMoney } from "../../format";
import {
  greeting,
  jakartaNow,
  longToday,
  monthRange,
  poDraftBlockers,
  shortDate,
  type ChipTone,
  type HomeSummary,
  type MonthRange,
  type NextUpAction,
  type NextUpItem,
  type Section,
  type WorkspaceId,
} from "../../home";
import { NEXT_UP_SOURCES, arrangeForPages, pageCount, pageOf, pageRange, pageStart, rowsPerPage, selectNextUp, type NextUpListId, type NextUpRowModel } from "../../nextUp";
import type { HomeSource } from "../../homeSource";
import { formatReportBps } from "../../poReportPage";
import { compactChartMoney } from "../../poReportChart";
import { useHomeData, type HomeData, type HomeSectionKey } from "../../useHomeData";
import { Button, Card } from "../ui";
import { HomeMonthChart } from "./HomeMonthChart";

// Issue #741 phase 2: the home dashboard, direction C "Desk". One ranked Next
// up list on the left -- fixes first, then offers about to lapse, then your
// drafts -- and the month beside it. Every row is one native <button> that
// goes to the real place; the workspace dock keeps every workspace one click
// away. `HomePage` is presentational (the snapshot harness renders it with
// fixed data); `HomeDashboard` connects it to a HomeSource.

/** The home's summary figures are IDR by contract (#741). */
export const HOME_IDR: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

export interface HomeNavigation {
  /** Run a Next up row: Fix, Final Save, Re-issue, Create PO or Resume. */
  onAction: (action: NextUpAction) => void;
  onNewQuotation: () => void;
  onNewPurchaseOrder: () => void;
  /** Workspace dock. */
  onOpenQuotation: () => void;
  onOpenPurchaseOrders: () => void;
  onOpenReports: () => void;
  onOpenAdmin?: () => void;
  onViewDrafts: () => void;
  onViewPODrafts: () => void;
  onOpenArchive: () => void;
  onOpenRecent: (quotationId: number, revision: number) => void;
}

export interface HomePageProps extends HomeNavigation {
  data: HomeData;
  /** Jakarta as-of instant, e.g. 2026-12-25T10:00:00+07:00. */
  asOf: string;
  displayName: string;
  isAdmin: boolean;
  /** The report currency for the admin month card; null when unknown. */
  currency: CurrencyInfo | null;
  onRetry: (key: HomeSectionKey) => void;
  /** The index of the first row Next up starts on (the snapshot harness; the page starts at 0). */
  startPage?: number;
  /** The workspace chip that starts active (harness only). */
  startFilter?: WorkspaceId;
}

// ── Small pieces ────────────────────────────────────────────────────────────

const iconProps = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

function PlusIcon() {
  return (
    <svg {...iconProps} width={16} height={16}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
function ChevronIcon() {
  return (
    <svg {...iconProps} width={14} height={14}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}
function ArrowIcon() {
  return (
    <svg {...iconProps} width={14} height={14}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg {...iconProps}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
function AlertIcon() {
  return (
    <svg {...iconProps} width={16} height={16}>
      <path d="M12 8v5M12 16.5v.5" />
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}
function QuotationIcon() {
  return (
    <svg {...iconProps}>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M15 3v4h4M9 12h6M9 16h6" />
    </svg>
  );
}
function PurchaseOrderIcon() {
  return (
    <svg {...iconProps}>
      <path d="M3 6h2l2 10h11l2-7H6" />
      <circle cx="9" cy="19" r="1.5" />
      <circle cx="17" cy="19" r="1.5" />
      <path d="M9 10h9" />
    </svg>
  );
}
function DeliveryOrderIcon() {
  return (
    <svg {...iconProps}>
      <path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" />
      <circle cx="7" cy="18" r="1.5" />
      <circle cx="18" cy="18" r="1.5" />
    </svg>
  );
}
function InvoiceIcon() {
  return (
    <svg {...iconProps}>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </svg>
  );
}
function AdminIcon() {
  return (
    <svg {...iconProps}>
      <path d="M12 3l7 3v6c0 4.2-2.8 7.3-7 9-4.2-1.7-7-4.8-7-9V6z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  );
}
function ReportsIcon() {
  return (
    <svg {...iconProps}>
      <path d="M4 20h16" />
      <path d="M7 20v-6M12 20V8M17 20v-9" />
      <path d="M5 9l4-4 3 3 5-5" />
    </svg>
  );
}

const CHIP_TONES: Record<ChipTone, string> = {
  neutral: "border-rule bg-paper-subtle text-ink-600",
  internal: "border-internal-200 bg-internal-50 text-internal-700",
  success: "border-success-200 bg-success-50 text-success-700",
  danger: "border-danger-200 bg-danger-50 text-danger-700",
};

/** A sentence-case status chip: calmer than the uppercase Badge in a list. */
function Chip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex max-w-full items-center truncate whitespace-nowrap rounded-md border px-2 py-0.5 text-caption font-medium ${CHIP_TONES[tone]}`}
    >
      {children}
    </span>
  );
}

function LinkButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-md px-2 text-small font-medium text-accent-700 transition-colors duration-150 hover:bg-accent-50 hover:text-accent-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
    >
      {children}
      <ChevronIcon />
    </button>
  );
}

/**
 * A "go to this list" link. Deliberately not the chevron LinkButton: two of
 * those side by side read as a breadcrumb ("Drafts > PO drafts").
 */
function ListLink({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-next-up-link=""
      onClick={onClick}
      className="inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-small font-medium text-accent-700 transition-colors duration-150 hover:bg-accent-50 hover:text-accent-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
    >
      {children}
      <ArrowIcon />
    </button>
  );
}

function SectionCard({
  title,
  action,
  children,
  className = "",
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={`@container flex min-w-0 flex-col overflow-hidden ${className}`}>
      <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule px-6 py-3">
        <h2 className="text-lead font-medium text-ink-900">{title}</h2>
        {action ? <div className="-ml-2 flex w-full flex-wrap items-center justify-start gap-x-3 gap-y-1 @sm:ml-auto @sm:w-auto @sm:justify-end">{action}</div> : null}
      </div>
      <div className="flex flex-1 flex-col">{children}</div>
    </Card>
  );
}

function SkeletonRows({ rows }: { rows: number }) {
  return (
    <ul aria-busy="true" aria-label="Loading" className="divide-y divide-rule">
      {Array.from({ length: rows }, (_, index) => (
        <li key={index} className="flex items-center gap-4 px-6 py-4">
          <span className="h-9 w-9 shrink-0 rounded-lg bg-paper-muted" />
          <span className="flex flex-1 flex-col gap-2">
            <span className="h-3 w-3/5 rounded bg-paper-muted" />
            <span className="h-2.5 w-2/5 rounded bg-paper-subtle" />
          </span>
        </li>
      ))}
    </ul>
  );
}

function RetryLine({ message, onRetry, note }: { message: string; onRetry: () => void; note?: string }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-t border-rule bg-danger-50 px-6 py-3 first:border-t-0">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center text-danger-600">
        <AlertIcon />
      </span>
      <span className="min-w-0 flex-1 text-small text-danger-700">
        {message}
        {note ? ` ${note}` : ""}
      </span>
      <Button size="xs" variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

// ── Header ──────────────────────────────────────────────────────────────────

function HomeHeader({
  asOf,
  displayName,
  status,
  onNewQuotation,
  onNewPurchaseOrder,
}: {
  asOf: string;
  displayName: string;
  status: string | null;
  onNewQuotation: () => void;
  onNewPurchaseOrder: () => void;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        <p className="text-small text-ink-500">{longToday(asOf)}</p>
        <h1 className="mt-1 text-display font-semibold text-ink-950">{greeting(asOf, displayName)}</h1>
        {status ? <p className="mt-2 text-body text-ink-500">{status}</p> : null}
      </div>
      <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto">
        <Button variant="secondary" aria-label="New purchase order" onClick={onNewPurchaseOrder}>
          New purchase order
        </Button>
        <Button variant="primary" aria-label="New quotation" leading={<PlusIcon />} onClick={onNewQuotation}>
          New quotation
        </Button>
      </div>
    </header>
  );
}

/** The one line that matters, or nothing. */
export function homeStatusLine(data: HomeData): string | null {
  if (data.poDrafts.status !== "ready") return null;
  const blocked = data.poDrafts.data.rows.filter((po) => poDraftBlockers(po).length > 0).length;
  if (blocked > 0) {
    return `${blocked} purchase order${blocked === 1 ? " needs" : "s need"} a fix before Final Save.`;
  }
  return null;
}

// ── Next up ─────────────────────────────────────────────────────────────────

function NextUpRow({
  item,
  onAction,
  style,
  flexClass,
}: {
  item: NextUpItem;
  onAction: (action: NextUpAction) => void;
  style?: CSSProperties;
  flexClass: string;
}) {
  return (
    <li className={flexClass} style={style}>
      <button
        type="button"
        aria-label={item.ariaLabel}
        data-next-up={item.action.kind}
        data-row-open=""
        onClick={() => onAction(item.action)}
        className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-6 py-4 text-left transition-colors duration-150 hover:bg-paper-subtle focus-visible:bg-paper-subtle focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/40 @sm:grid-cols-[auto_minmax(0,1fr)_auto] @2xl:grid-cols-[auto_minmax(0,1fr)_11rem_6.5rem]"
      >
        <span
          aria-hidden="true"
          className={`hidden h-9 w-9 items-center justify-center rounded-lg @sm:row-span-2 @sm:flex @2xl:row-span-1 ${
            item.kind === "po" ? "bg-paper-muted text-ink-700" : "bg-accent-50 text-accent-700"
          }`}
        >
          {item.kind === "po" ? <PurchaseOrderIcon /> : <QuotationIcon />}
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 text-body font-medium text-ink-900 @2xl:line-clamp-1">
            {item.titleNumber ? (
              <>
                <span className="tnum">{item.titleNumber}</span>
                {item.title ? " · " : ""}
              </>
            ) : null}
            {item.title}
          </span>
          <span className="block truncate text-small text-ink-500">{item.meta}</span>
        </span>
        <span className="col-start-1 row-start-2 min-w-0 @sm:col-start-2 @2xl:col-start-auto @2xl:row-start-auto">
          <Chip tone={item.chip.tone}>{item.chip.text}</Chip>
        </span>
        <span className="col-start-2 row-span-2 row-start-1 inline-flex @sm:col-start-3 items-center justify-end gap-1 whitespace-nowrap text-small font-medium text-accent-700 group-hover:text-accent-800 @2xl:col-start-auto @2xl:row-span-1 @2xl:row-start-auto">
          <span className="hidden @2xl:inline">{item.verb}</span>
          <ChevronIcon />
        </span>
      </button>
    </li>
  );
}

function WorkspaceIcon({ workspace }: { workspace: WorkspaceId }) {
  return workspace === "po" ? <PurchaseOrderIcon /> : workspace === "do" ? <DeliveryOrderIcon /> : workspace === "invoice" ? <InvoiceIcon /> : <QuotationIcon />;
}

/** A group row: three or more rows of one workspace and reason, one Review button. */
function NextUpGroupRow({
  row,
  onReview,
  style,
  flexClass,
}: {
  row: Extract<NextUpRowModel, { type: "group" }>;
  onReview: () => void;
  style?: CSSProperties;
  flexClass: string;
}) {
  return (
    <li className={flexClass} style={style}>
      <button
        type="button"
        aria-label={`Review: ${row.title}`}
        data-next-up="group"
        data-row-open=""
        onClick={onReview}
        className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-6 py-4 text-left transition-colors duration-150 hover:bg-paper-subtle focus-visible:bg-paper-subtle focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/40 @sm:grid-cols-[auto_minmax(0,1fr)_auto] @2xl:grid-cols-[auto_minmax(0,1fr)_11rem_6.5rem]"
      >
        <span
          aria-hidden="true"
          className={`hidden h-9 w-9 items-center justify-center rounded-lg @sm:row-span-2 @sm:flex @2xl:row-span-1 ${
            row.workspace === "po" ? "bg-paper-muted text-ink-700" : "bg-accent-50 text-accent-700"
          }`}
        >
          <WorkspaceIcon workspace={row.workspace} />
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 text-body font-medium text-ink-900 @2xl:line-clamp-1">{row.title}</span>
          <span className="block truncate text-small text-ink-500">Open the list to work through them</span>
        </span>
        <span className="col-start-1 row-start-2 min-w-0 @sm:col-start-2 @2xl:col-start-auto @2xl:row-start-auto">
          <Chip tone={row.tier === "fix" ? "internal" : row.tier === "ready" ? "success" : "neutral"}>
            {row.count} {row.tier === "fix" ? "to fix" : row.tier === "ready" ? "ready" : "open"}
          </Chip>
        </span>
        <span className="col-start-2 row-span-2 row-start-1 inline-flex @sm:col-start-3 items-center justify-end gap-1 whitespace-nowrap text-small font-medium text-accent-700 group-hover:text-accent-800 @2xl:col-start-auto @2xl:row-span-1 @2xl:row-start-auto">
          <span className="hidden @2xl:inline">Review</span>
          <ChevronIcon />
        </span>
      </button>
    </li>
  );
}

/** A side-by-side Next up row is exactly this tall; the page size is the list height over it (#748). */
export const NEXT_UP_ROW_PX = 76;
/** Tailwind `xl`: where Next up and the right column sit side by side. */
const SIDE_BY_SIDE_QUERY = "(min-width: 80rem)";

function useSideBySide(): boolean {
  const query = typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(SIDE_BY_SIDE_QUERY) : null;
  const [matches, setMatches] = useState(query?.matches ?? false);
  useEffect(() => {
    if (query === null) return;
    const update = () => setMatches(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** Rows that fit in the list; measured on the list itself and re-measured on resize. */
function useRowsPerPage(listRef: RefObject<HTMLElement | null>, sideBySide: boolean, measuring: boolean): number {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const node = listRef.current;
    if (!sideBySide || !measuring || node === null) return;
    setHeight(node.clientHeight);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setHeight(node.clientHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, [listRef, sideBySide, measuring]);
  return rowsPerPage({ sideBySide, listHeight: height, rowHeight: NEXT_UP_ROW_PX });
}

function PagerButton({ label, direction, disabled, onClick }: { label: string; direction: "prev" | "next"; disabled: boolean; onClick: () => void }) {
  // aria-disabled, not disabled: focus stays on the button just pressed, even on the last page.
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={disabled}
      data-next-up-pager={direction}
      onClick={() => {
        if (!disabled) onClick();
      }}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-lead leading-none transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
        disabled ? "text-ink-300" : "text-ink-700 hover:bg-paper-subtle"
      }`}
    >
      <span aria-hidden="true">{direction === "prev" ? "‹" : "›"}</span>
    </button>
  );
}

function NextUp({
  data,
  asOf,
  onAction,
  onRetry,
  onViewList,
  startPage = 0,
  startFilter,
}: {
  data: HomeData;
  asOf: string;
  onAction: (action: NextUpAction) => void;
  onRetry: (key: HomeSectionKey) => void;
  onViewList: (list: NextUpListId) => void;
  startPage?: number;
  startFilter?: WorkspaceId;
}) {
  const [filterChoice, setFilter] = useState<WorkspaceId | "all">(startFilter ?? "all");
  // The page is kept as the index of its first row, so a resize keeps that row on screen.
  const [start, setStart] = useState(startPage);
  const sectionKeys = [...new Set(NEXT_UP_SOURCES.flatMap((source) => source.sections))];
  const sources: { key: HomeSectionKey; section: Section<unknown> }[] = sectionKeys.map((key) => ({ key, section: data[key] as Section<unknown> }));
  const failed = sources.filter(
    (entry): entry is { key: HomeSectionKey; section: { status: "error"; message: string } } =>
      entry.section.status === "error"
  );
  const pending = sources.some((entry) => entry.section.status === "loading");
  const allPending = sources.every((entry) => entry.section.status === "loading");
  const candidates = useMemo(
    () => NEXT_UP_SOURCES.flatMap((source) => source.candidates({ today: asOf, data })),
    [asOf, data]
  );
  const total = candidates.length;
  // Chips: only workspaces that have work, and only when two or more do.
  const chips = NEXT_UP_SOURCES.map((source) => ({
    id: source.workspace,
    label: source.label,
    count: candidates.filter((item) => item.workspace === source.workspace).length,
  })).filter((chip) => chip.count > 0);
  const showChips = chips.length >= 2;
  const filter = showChips && chips.some((chip) => chip.id === filterChoice) ? filterChoice : "all";
  const inScope = useMemo(() => (filter === "all" ? candidates : candidates.filter((item) => item.workspace === filter)), [candidates, filter]);
  const ranked = useMemo(() => selectNextUp(inScope, NEXT_UP_SOURCES), [inScope]);
  // The header links follow the filter: one per workspace that has rows in scope.
  const inView = new Set<WorkspaceId>(inScope.map((item) => item.workspace));
  const links = NEXT_UP_SOURCES.filter((source) => inView.has(source.workspace)).flatMap((source) => source.links);
  const listOf = (row: Extract<NextUpRowModel, { type: "group" }>) => () => onViewList(row.list);

  const sideBySide = useSideBySide();
  const listRef = useRef<HTMLDivElement>(null);
  const showingList = !allPending && total > 0;
  const perPage = useRowsPerPage(listRef, sideBySide, showingList);
  // Page 1 carries each workspace's best row; a chip (one workspace) is plain rank order.
  const rows = useMemo(() => arrangeForPages(ranked, perPage), [ranked, perPage]);
  const pages = pageCount(rows.length, perPage);
  const page = pageOf(start, perPage, rows.length);
  const range = pageRange(page, perPage, rows.length);
  const pageRows = rows.slice(page * perPage, (page + 1) * perPage);
  const lastPage = page === pages - 1;
  // Non-last pages share the slack between their rows so there is no gap; the
  // last page keeps natural rows at the top with blank space beneath.
  const fill = sideBySide && !lastPage && !pending;
  const go = (target: number) => setStart(pageStart(Math.min(pages - 1, Math.max(0, target)), perPage));
  const choose = (next: WorkspaceId | "all") => {
    setFilter(next);
    setStart(0);
  };
  const rowStyle = sideBySide ? { minHeight: NEXT_UP_ROW_PX, height: fill ? undefined : NEXT_UP_ROW_PX } : undefined;
  const rowFlex = sideBySide ? (fill ? "flex flex-1 basis-0" : "flex flex-none") : "";

  return (
    <SectionCard
      title="Next up"
      className="xl:self-stretch"
      action={
        links.length > 0 ? (
          <>
            {links.map((link) => (
              <ListLink key={link.id} label={link.ariaLabel} onClick={() => onViewList(link.id)}>
                {link.label}
              </ListLink>
            ))}
          </>
        ) : undefined
      }
    >
      {failed.map((entry) => (
        <RetryLine
          key={entry.key}
          message={entry.section.message}
          note="The list may be incomplete."
          onRetry={() => onRetry(entry.key)}
        />
      ))}
      {showChips && !allPending ? (
        <div role="group" aria-label="Filter by workspace" className="flex flex-wrap gap-2 border-b border-rule px-6 py-2.5">
          {[{ id: "all" as const, label: "All", count: total }, ...chips].map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                data-next-up-filter={chip.id}
                onClick={() => choose(chip.id)}
                className={`inline-flex min-h-7 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-caption font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
                  active ? "border-accent-300 bg-accent-50 text-accent-800" : "border-rule bg-white text-ink-600 hover:bg-paper-subtle"
                }`}
              >
                {chip.label}
                <span className="tnum text-ink-500">{chip.count}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="relative flex-1 xl:min-h-57">
        <div ref={listRef} className="xl:absolute xl:inset-0 xl:flex xl:flex-col xl:overflow-hidden">
          {allPending ? (
            <SkeletonRows rows={5} />
          ) : total === 0 && failed.length === 0 && !pending ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
              <span aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-full bg-success-50 text-success-600">
                <CheckIcon />
              </span>
              <p className="text-lead font-medium text-ink-900">Nothing in progress</p>
              <p className="max-w-sm text-small text-ink-500">Drafts, POs to finish and offers about to lapse line up here.</p>
            </div>
          ) : (
            <>
              {pageRows.length > 0 ? (
                <ul className="divide-y divide-rule xl:flex xl:min-h-0 xl:flex-1 xl:flex-col">
                  {pageRows.map((row) =>
                    row.type === "item" ? (
                      <NextUpRow key={row.item.key} item={row.item} onAction={onAction} style={rowStyle} flexClass={rowFlex} />
                    ) : (
                      <NextUpGroupRow key={row.key} row={row} onReview={listOf(row)} style={rowStyle} flexClass={rowFlex} />
                    )
                  )}
                </ul>
              ) : null}
              {pending ? <SkeletonRows rows={2} /> : null}
            </>
          )}
        </div>
      </div>
      {!allPending && (total > 0 || failed.length > 0 || pending) ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-rule px-6 py-2 text-caption text-ink-500">
          <span>Fixes first; every workspace keeps a place.</span>
          {pages > 1 ? (
            <nav aria-label="Next up pages" className="-mr-2 flex shrink-0 items-center gap-1">
              <span aria-live="polite" className="tnum whitespace-nowrap px-1 text-small text-ink-600">
                {range.from === range.to ? range.from : `${range.from}–${range.to}`} of {range.total}
              </span>
              <PagerButton label="Previous page of Next up" direction="prev" disabled={page === 0} onClick={() => go(page - 1)} />
              <PagerButton label="Next page of Next up" direction="next" disabled={lastPage} onClick={() => go(page + 1)} />
            </nav>
          ) : null}
        </div>
      ) : null}
    </SectionCard>
  );
}

// ── Month cards ─────────────────────────────────────────────────────────────

function MonthSkeleton({ tall }: { tall: boolean }) {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
      <span className="h-8 w-48 rounded bg-paper-muted" />
      <span className={`${tall ? "h-32" : "h-16"} rounded-lg bg-paper-subtle`} />
    </div>
  );
}

function MonthError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center text-danger-600">
        <AlertIcon />
      </span>
      <p className="min-w-0 flex-1 text-body text-ink-700">{message}</p>
      <Button size="xs" variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

function Figure({
  label,
  value,
  align = "left",
  tone = "ink",
}: {
  label: string;
  value: ReactNode;
  align?: "left" | "right";
  tone?: "ink" | "accent" | "muted";
}) {
  const color = tone === "accent" ? "text-accent-700" : tone === "muted" ? "text-ink-500" : "text-ink-900";
  return (
    <div className={`min-w-0 ${align === "right" ? "text-right" : ""}`}>
      <dt className="text-caption text-ink-500">{label}</dt>
      <dd className={`tnum mt-1 whitespace-nowrap text-body font-medium ${color}`}>{value}</dd>
    </div>
  );
}

function AdminMonthCard({
  section,
  range,
  currency,
  onRetry,
}: {
  section: NonNullable<HomeData["month"]>;
  range: MonthRange;
  currency: CurrencyInfo | null;
  onRetry: () => void;
}) {
  const money = (value: number) => (currency === null ? compactChartMoney(null, value) : formatMoney(currency, value));
  const short = (value: number) => compactChartMoney(currency, value);
  return (
    <Card className="flex flex-col gap-4 p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lead font-medium text-ink-900">{range.label}</h2>
        <span className="text-caption text-ink-500">Purchase orders</span>
      </div>
      {section.status === "loading" ? (
        <MonthSkeleton tall />
      ) : section.status === "error" ? (
        <MonthError message={section.message} onRetry={onRetry} />
      ) : (
        <>
          <div>
            <p className={`tnum whitespace-nowrap text-display font-semibold ${section.data.amount === 0 ? "text-ink-300" : "text-ink-950"}`}>
              {money(section.data.amount)}
            </p>
            <p className="tnum mt-1 text-small text-ink-500">
              {section.data.poCount === 0
                ? "No purchase orders saved this month yet"
                : `${section.data.poCount} saved · margin ${formatReportBps(section.data.marginBps)}`}
            </p>
          </div>
          {/* An empty month with no forecast has nothing to plot: the line
              under the figure already says so. */}
          {section.data.amount === 0 && section.data.remainder === null ? null : (
            <HomeMonthChart
              daily={section.data.daily}
              daysInMonth={section.data.daysInMonth}
              remainder={section.data.remainder}
              currency={currency}
              monthShort={range.label.slice(0, 3)}
            />
          )}
          <dl className="grid grid-cols-2 items-end gap-4 border-t border-rule pt-4">
            <Figure
              label="Projected month end"
              tone={section.data.remainder ? "accent" : "muted"}
              value={section.data.remainder ? short(section.data.amount + section.data.remainder.base) : "Not enough history"}
            />
            <Figure label="Unsold on open quotations" align="right" value={short(section.data.unsold)} />
          </dl>
        </>
      )}
    </Card>
  );
}

/** Thin daily columns: quotations issued per day this month. */
function DailyBars({ values, daysInMonth, label }: { values: number[]; daysInMonth: number; label: string }) {
  const max = Math.max(...values, 1);
  return (
    <div role="img" aria-label={label} className="flex h-14 items-end gap-[3px]">
      {Array.from({ length: daysInMonth }, (_, index) => {
        const value = values[index];
        const future = value === undefined;
        return (
          <span
            key={index}
            className={`flex-1 rounded-sm ${future ? "bg-paper-muted" : value === 0 ? "bg-rule" : "bg-accent-300"}`}
            style={{ height: future || value === 0 ? "3px" : `${Math.max(14, (value / max) * 100)}%` }}
          />
        );
      })}
    </div>
  );
}

function StaffMonthCard({
  summary,
  awaiting,
  range,
  onRetry,
}: {
  summary: Section<HomeSummary>;
  awaiting: HomeData["awaiting"];
  range: MonthRange;
  onRetry: () => void;
}) {
  return (
    <Card className="flex flex-col gap-4 p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lead font-medium text-ink-900">{range.label}</h2>
        <span className="text-caption text-ink-500">Quotations</span>
      </div>
      {summary.status === "loading" ? (
        <MonthSkeleton tall={false} />
      ) : summary.status === "error" ? (
        <MonthError message={summary.message} onRetry={onRetry} />
      ) : (
        (() => {
          const issued = summary.data.quotationsIssued + summary.data.quotationsRevised;
          return (
            <>
              <div>
                <p className={`tnum whitespace-nowrap text-display font-semibold ${issued === 0 ? "text-ink-300" : "text-ink-950"}`}>
                  {formatMoney(HOME_IDR, summary.data.quotedAmountMinor)}
                </p>
                <p className="tnum mt-1 text-small text-ink-500">
                  {issued === 0
                    ? "No quotations issued this month yet"
                    : `quoted in ${summary.data.quotationsIssued} new${
                        summary.data.quotationsRevised > 0 ? ` and ${summary.data.quotationsRevised} revised` : ""
                      } quotation${issued === 1 ? "" : "s"}`}
                </p>
              </div>
              {issued === 0 ? null : (
                <DailyBars
                  values={summary.data.quotationsPerDay}
                  daysInMonth={range.daysInMonth}
                  label={`Quotations issued per day in ${range.label}`}
                />
              )}
              <dl className="grid grid-cols-2 items-end gap-4 border-t border-rule pt-4">
                <Figure label="POs received" value={summary.data.purchaseOrdersReceived} />
                <Figure
                  label="Waiting for a PO"
                  align="right"
                  value={awaiting.status === "ready" ? awaiting.data.total : "—"}
                />
              </dl>
            </>
          );
        })()
      )}
    </Card>
  );
}

// ── Recent quotations ───────────────────────────────────────────────────────

function RecentQuotations({
  section,
  onRetry,
  onOpen,
  onOpenArchive,
}: {
  section: HomeData["recent"];
  onRetry: () => void;
  onOpen: (quotationId: number, revision: number) => void;
  onOpenArchive: () => void;
}) {
  return (
    <SectionCard
      title="Recent quotations"
      action={
        <LinkButton label="Open the quotation archive" onClick={onOpenArchive}>
          Archive
        </LinkButton>
      }
    >
      {section.status === "loading" ? (
        <SkeletonRows rows={3} />
      ) : section.status === "error" ? (
        <RetryLine message={section.message} onRetry={onRetry} />
      ) : section.data.rows.length === 0 ? (
        <p className="px-6 py-6 text-body text-ink-500">No quotations yet</p>
      ) : (
        <ul className="divide-y divide-rule">
          {section.data.rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                aria-label={`Open quotation ${row.quoteNumber}, ${row.customerName}`}
                data-row-open=""
                onClick={() => onOpen(row.id, row.revision)}
                className="flex w-full min-w-0 items-center gap-4 px-6 py-3.5 text-left transition-colors duration-150 hover:bg-paper-subtle focus-visible:bg-paper-subtle focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/40"
              >
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-body font-medium text-ink-900">{row.customerName}</span>
                  <span className="block truncate text-small text-ink-500">
                    <span className="tnum">{row.quoteNumber}</span>
                    {row.revision > 0 ? ` · Rev ${String(row.revision).padStart(2, "0")}` : ""} · {shortDate(row.createdAt)}
                  </span>
                </span>
                <span className="tnum shrink-0 whitespace-nowrap text-body font-medium text-ink-900">{row.displayGrand}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

// ── Workspaces ──────────────────────────────────────────────────────────────

interface Destination {
  key: string;
  title: string;
  meta: string;
  ariaLabel: string;
  icon: ReactNode;
  onClick?: () => void;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/**
 * Every workspace one click away, with the accessible names the previous home
 * used ("Open Quotation", "Open Purchase Orders", "Open Reports", "Open Admin
 * Dashboard", "Delivery Order (coming later)", "Invoice (coming later)").
 * Reports and Admin render only for an admin.
 */
function WorkspaceDock({
  isAdmin,
  draftCount,
  poDraftCount,
  nav,
}: {
  isAdmin: boolean;
  draftCount: number | null;
  poDraftCount: number | null;
  nav: HomeNavigation;
}) {
  const destinations: Destination[] = [
    {
      key: "quotation",
      title: "Quotation",
      meta: draftCount ? plural(draftCount, "draft") : "Editor and archive",
      ariaLabel: "Open Quotation",
      icon: <QuotationIcon />,
      onClick: nav.onOpenQuotation,
    },
    {
      key: "po",
      title: "Purchase Order",
      meta: poDraftCount ? plural(poDraftCount, "draft") : "Editor and archive",
      ariaLabel: "Open Purchase Orders",
      icon: <PurchaseOrderIcon />,
      onClick: nav.onOpenPurchaseOrders,
    },
    ...(isAdmin
      ? [
          { key: "reports", title: "Reports", meta: "PO performance", ariaLabel: "Open Reports", icon: <ReportsIcon />, onClick: nav.onOpenReports },
          ...(nav.onOpenAdmin
            ? [{ key: "admin", title: "Admin", meta: "Team and settings", ariaLabel: "Open Admin Dashboard", icon: <AdminIcon />, onClick: nav.onOpenAdmin }]
            : []),
        ]
      : []),
    { key: "do", title: "Delivery Order", meta: "Coming later", ariaLabel: "Delivery Order (coming later)", icon: <DeliveryOrderIcon /> },
    { key: "invoice", title: "Invoice", meta: "Coming later", ariaLabel: "Invoice (coming later)", icon: <InvoiceIcon /> },
  ];
  const columns = destinations.length === 6 ? "md:grid-cols-3 xl:grid-cols-6" : destinations.length === 5 ? "md:grid-cols-3 xl:grid-cols-5" : "xl:grid-cols-4";

  return (
    <nav aria-label="Workspaces">
      <h2 className="mb-3 text-caption font-medium uppercase tracking-[0.14em] text-ink-500">Workspaces</h2>
      <ul className={`grid grid-cols-2 gap-3 ${columns}`}>
        {destinations.map((destination) => {
          const disabled = destination.onClick === undefined;
          return (
            <li key={destination.key} className="min-w-0">
              <button
                type="button"
                aria-label={destination.ariaLabel}
                disabled={disabled}
                aria-disabled={disabled ? "true" : undefined}
                onClick={destination.onClick}
                className={`flex w-full min-w-0 items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
                  disabled
                    ? "border-dashed border-rule bg-transparent"
                    : "border-rule bg-white shadow-card hover:border-accent-200 hover:bg-accent-50/40"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg sm:flex ${
                    disabled ? "text-ink-300" : "bg-accent-50 text-accent-700"
                  }`}
                >
                  {destination.icon}
                </span>
                <span className="min-w-0">
                  <span className={`block truncate text-body font-medium ${disabled ? "text-ink-400" : "text-ink-900"}`}>
                    {destination.title}
                  </span>
                  <span className="block truncate text-caption text-ink-500">{destination.meta}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────

export function HomePage(props: HomePageProps) {
  const { data, asOf, displayName, isAdmin, currency, onRetry } = props;
  const range = useMemo(() => monthRange(asOf), [asOf]);
  return (
    <div className="flex flex-col gap-8">
      <HomeHeader
        asOf={asOf}
        displayName={displayName}
        status={homeStatusLine(data)}
        onNewQuotation={props.onNewQuotation}
        onNewPurchaseOrder={props.onNewPurchaseOrder}
      />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px] 2xl:grid-cols-[minmax(0,1fr)_440px]">
        <NextUp
          data={data}
          asOf={asOf}
          onAction={props.onAction}
          onRetry={onRetry}
          startPage={props.startPage}
          startFilter={props.startFilter}
          onViewList={(list) => (list === "po-drafts" ? props.onViewPODrafts() : props.onViewDrafts())}
        />
        <div className="flex min-w-0 flex-col gap-6">
          {data.month !== null ? (
            <AdminMonthCard section={data.month} range={range} currency={currency} onRetry={() => onRetry("month")} />
          ) : data.summary !== null ? (
            <StaffMonthCard summary={data.summary} awaiting={data.awaiting} range={range} onRetry={() => onRetry("summary")} />
          ) : null}
          <RecentQuotations
            section={data.recent}
            onRetry={() => onRetry("recent")}
            onOpen={props.onOpenRecent}
            onOpenArchive={props.onOpenArchive}
          />
        </div>
      </div>
      <WorkspaceDock
        isAdmin={isAdmin}
        draftCount={data.drafts.status === "ready" ? data.drafts.data.total : null}
        poDraftCount={data.poDrafts.status === "ready" ? data.poDrafts.data.total : null}
        nav={props}
      />
    </div>
  );
}

export interface HomeDashboardProps extends HomeNavigation {
  source: HomeSource;
  displayName: string;
  isAdmin: boolean;
  /** The admin report's currency entry; its code selects the report. */
  currency: CurrencyInfo | null;
  /** Injected in tests; the page reads the clock once per mount otherwise. */
  now?: Date;
}

/** The connected home: loads each section from the source on mount. */
export function HomeDashboard({ source, displayName, isAdmin, currency, now, ...nav }: HomeDashboardProps) {
  const [asOf] = useState(() => jakartaNow(now ?? new Date()));
  const range = useMemo(() => monthRange(asOf), [asOf]);
  const { data, retry } = useHomeData({ source, isAdmin, range, currency: currency?.code ?? "IDR" });
  return (
    <HomePage
      {...nav}
      data={data}
      asOf={asOf}
      displayName={displayName}
      isAdmin={isAdmin}
      currency={currency}
      onRetry={retry}
    />
  );
}
