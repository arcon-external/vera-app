import type { ReactNode } from "react";
import { Badge } from "./ui";

export type DiffSide = "po" | "quotation";

export type DiffStatus = "changed" | "missing" | "extra" | "matched";

const SIDE_LABEL: Record<DiffSide, string> = {
  po: "PO ENTRY",
  quotation: "QUOTATION",
};

const SIDE_SURFACE: Record<DiffSide, string> = {
  po: "border-rule bg-paper-subtle",
  quotation: "border-accent-200 bg-accent-50/60",
};

const STATUS_LABEL: Record<DiffStatus, string> = {
  changed: "Changed",
  missing: "Missing",
  extra: "Extra",
  matched: "Matched",
};

const STATUS_TONE: Record<
  DiffStatus,
  "neutral" | "internal" | "success" | "accent" | "danger"
> = {
  changed: "accent",
  missing: "danger",
  extra: "internal",
  matched: "success",
};

export function DiffStatusChip({ status }: { status: DiffStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}

export function DiffDivider() {
  return (
    <span
      aria-hidden="true"
      className="flex items-center justify-center py-0.5 text-title leading-none text-ink-300 sm:py-0"
    >
      <span className="hidden sm:inline">≠</span>
      <span className="sm:hidden">↓</span>
    </span>
  );
}

export interface DiffValueProps {
  side: DiffSide;
  value: ReactNode;
  caption?: ReactNode;
  selected?: boolean;
  muted?: boolean;
  empty?: boolean;
  nowrap?: boolean;
  children?: ReactNode;
  onSelect?: () => void;
  ariaLabel?: string;
  ariaPressed?: boolean;
}

export function DiffValue({
  side,
  value,
  caption,
  selected = false,
  muted = false,
  empty = false,
  nowrap = false,
  children,
  onSelect,
  ariaLabel,
  ariaPressed,
}: DiffValueProps) {
  const classes = [
    "grid min-w-0 content-start gap-2 rounded-lg border p-3 text-left",
    SIDE_SURFACE[side],
    selected ? "ring-2 ring-accent-500/40" : "",
    muted ? "opacity-80" : "",
    onSelect
      ? "transition-[border-color,background-color,box-shadow] duration-150 ease-out-quart hover:border-accent-300 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/50"
      : "",
  ]
    .filter((part) => part !== "")
    .join(" ");

  const content = (
    <>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-micro font-medium uppercase tracking-[0.12em] text-ink-500">
          {SIDE_LABEL[side]}
        </span>
        {selected ? (
          <span className="inline-flex items-center gap-1 text-caption font-medium text-accent-700">
            <span aria-hidden="true">✓</span>
            Will be used
          </span>
        ) : null}
      </span>
      {caption !== undefined ? (
        <span className="text-caption text-ink-500">{caption}</span>
      ) : null}
      {empty ? (
        <span className="flex">
          <EmptyValue />
        </span>
      ) : (
        <span
          data-value="true"
          className={[
            "tnum text-small",
            nowrap ? "whitespace-nowrap" : "",
            muted
              ? "font-medium text-ink-500"
              : side === "quotation"
                ? "font-semibold text-accent-800"
                : "font-semibold text-ink-950",
          ]
            .filter((part) => part !== "")
            .join(" ")}
        >
          {value}
        </span>
      )}
      {children ? (
        <span className="mt-1 flex flex-wrap items-center gap-2">{children}</span>
      ) : null}
    </>
  );

  const data = {
    "data-side": side,
    "data-selected": selected ? "true" : "false",
  };

  if (onSelect !== undefined) {
    return (
      <button
        type="button"
        {...data}
        aria-label={ariaLabel}
        aria-pressed={ariaPressed ?? selected}
        onClick={onSelect}
        className={classes}
      >
        {content}
      </button>
    );
  }
  return (
    <div {...data} className={classes}>
      {content}
    </div>
  );
}

export interface DiffChoiceProps {
  label: string;
  poValue: string;
  quotationValue: string;
  choice?: DiffSide;
  money?: boolean;
  onChoose: (side: DiffSide) => void;
  children?: ReactNode;
}

export function DiffChoice({
  label,
  poValue,
  quotationValue,
  choice,
  money = false,
  onChoose,
  children,
}: DiffChoiceProps) {
  const hint = (
    <span className="text-small font-medium text-accent-700">Use this value</span>
  );
  return (
    <div
      role="group"
      aria-label={label}
      className="grid gap-2 rounded-lg border border-rule bg-white p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-small font-medium text-ink-900">{label}</p>
        <DiffStatusChip status="changed" />
      </div>
      <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-stretch">
        <DiffValue
          side="po"
          value={poValue}
          empty={poValue === ""}
          nowrap={money}
          selected={choice === "po"}
          muted={choice === "quotation"}
          onSelect={() => onChoose("po")}
          ariaLabel={`Use PO entry for ${label}`}
          ariaPressed={choice === "po"}
        >
          {choice === "po" ? null : hint}
        </DiffValue>
        <DiffDivider />
        <DiffValue
          side="quotation"
          value={quotationValue}
          empty={quotationValue === ""}
          nowrap={money}
          selected={choice === "quotation"}
          muted={choice === "po"}
          onSelect={() => onChoose("quotation")}
          ariaLabel={`Use Quotation for ${label}`}
          ariaPressed={choice === "quotation"}
        >
          {choice === "quotation" ? null : hint}
        </DiffValue>
      </div>
      {children}
    </div>
  );
}

export interface DiffSummaryProps {
  differences: number;
  missing: number;
  extra: number;
}

function summaryCount(value: number, singular: string, plural: string): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

export function DiffSummary({ differences, missing, extra }: DiffSummaryProps) {
  return (
    <section
      aria-label="Review summary"
      data-testid="po-diff-summary"
      data-differences={differences}
      data-missing={missing}
      data-extra={extra}
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-white px-4 py-3 shadow-card"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-caption text-ink-500">
          <span className="tnum font-semibold text-ink-900">{differences}</span>{" "}
          {differences === 1 ? "difference" : "differences"}
        </span>
        <span className="text-caption text-ink-500">
          <span className="tnum font-semibold text-ink-900">{missing}</span>{" "}
          {missing === 1 ? "missing line" : "missing lines"}
        </span>
        <span className="text-caption text-ink-500">
          <span className="tnum font-semibold text-ink-900">{extra}</span>{" "}
          {extra === 1 ? "extra line" : "extra lines"}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-caption text-ink-500">
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 rounded-full border border-rule bg-paper-subtle"
          />
          PO entry
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 rounded-full border border-accent-300 bg-accent-100"
          />
          Quotation
        </span>
      </div>
      <span className="sr-only">
        Differences: {summaryCount(differences, "value", "values")}. Missing:{" "}
        {summaryCount(missing, "line", "lines")}. Extra:{" "}
        {summaryCount(extra, "line", "lines")}.
      </span>
    </section>
  );
}

export interface LineMatchRowProps {
  status: DiffStatus;
  title: ReactNode;
  detail?: ReactNode;
  po: ReactNode;
  quotation: ReactNode;
  actions?: ReactNode;
  note?: ReactNode;
}

export function LineMatchRow({
  status,
  title,
  detail,
  po,
  quotation,
  actions,
  note,
}: LineMatchRowProps) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 rounded-lg border border-rule bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <DiffStatusChip status={status} />
        <p className="text-small font-medium text-ink-900">{title}</p>
        {note}
      </div>
      {detail !== undefined ? (
        <p className="text-caption text-ink-500">{detail}</p>
      ) : null}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
        <div className="rounded-md border border-rule bg-paper-subtle px-2.5 py-2">
          <span className="text-micro font-medium uppercase tracking-[0.12em] text-ink-500">
            {SIDE_LABEL.po}
          </span>
          <div className="mt-1 text-small text-ink-800">{po}</div>
        </div>
        <div className="rounded-md border border-accent-200 bg-accent-50/60 px-2.5 py-2">
          <span className="text-micro font-medium uppercase tracking-[0.12em] text-ink-500">
            {SIDE_LABEL.quotation}
          </span>
          <div className="mt-1 text-small text-ink-800">{quotation}</div>
        </div>
      </div>
      {actions !== undefined ? (
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export function EmptyValue() {
  return (
    <span
      data-empty="true"
      className="inline-flex min-h-6 items-center rounded-md border border-dashed border-ink-300 px-2 text-caption italic text-ink-400"
    >
      (empty)
    </span>
  );
}

export function AcknowledgedChip() {
  return <Badge tone="success">ACKNOWLEDGED</Badge>;
}
