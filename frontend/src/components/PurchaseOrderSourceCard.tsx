import { memo, useId, useState, type ReactNode } from "react";
import { sourceLabel, type POComparison } from "../poFinalize";
import {
  PURCHASE_ORDER_LINK_REQUIRED_COPY,
  type PurchaseOrderSourceState,
} from "../purchaseOrder";
import { Button } from "./ui";

export interface PurchaseOrderSourceCardProps {
  sourceState: PurchaseOrderSourceState;
  quoteNumber: string;
  sourceRevision: number;
  customerName: string;
  /**
   * The editable lines in display order; the comparison's extra line numbers
   * are 1-based references into this list for their descriptions.
   */
  lines: ReadonlyArray<{ description: string }>;
  /** Advisory differences from the linked quotation, when a live source exists. */
  quoteComparison: POComparison | null;
  correcting?: boolean;
  onLinkQuotation?: () => void;
  className?: string;
  /** Groups that start open; for static renders only, staff open them by click. */
  initiallyOpenGroups?: ReadonlyArray<"differences" | "missing" | "extra">;
}

type ComparisonGroup = "differences" | "missing" | "extra";

// Rows share one box: label block left, count right, text on the card's content
// edge. The button rows bleed their hover fill 4px outward (-mx-1 + px-1) so a
// static row and a button row put the same text on the same line.
const ROW_BUTTON =
  "-mx-1 grid w-[calc(100%+0.5rem)] grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md px-1 py-1.5 text-left text-small transition-colors hover:bg-paper-subtle focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40";
const ROW_STATIC =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-1.5 text-small text-ink-500";

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
      className={`size-3 shrink-0 text-ink-400 transition-transform ease-out-quart ${
        open ? "rotate-90" : ""
      }`}
    >
      <path d="M4.5 2.5 8.5 6l-4 3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M3 8.5l3.2 3.2L13 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ComparisonSection({
  comparison,
  lines,
  initiallyOpen,
}: {
  comparison: POComparison;
  lines: ReadonlyArray<{ description: string }>;
  initiallyOpen: ReadonlyArray<ComparisonGroup>;
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<ComparisonGroup>>(
    () => new Set(initiallyOpen)
  );
  const idBase = useId();
  const toggle = (group: ComparisonGroup) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });

  const differenceCount = comparison.differences.length;
  const missingCount = comparison.missing.length;
  const extraCount = comparison.extraLineNumbers.length;
  const matches =
    differenceCount === 0 && missingCount === 0 && extraCount === 0;

  const row = (
    group: ComparisonGroup,
    label: string,
    count: number,
    items: ReactNode
  ) => {
    if (count === 0) {
      return (
        <li key={group}>
          <div className={ROW_STATIC}>
            <span className="flex min-w-0 items-center gap-1.5">
              <span aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{label}</span>
            </span>{" "}
            <span className="tnum whitespace-nowrap text-right">{count}</span>
          </div>
        </li>
      );
    }
    const open = expanded.has(group);
    const listId = `${idBase}-${group}`;
    return (
      <li key={group}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          className={ROW_BUTTON}
          onClick={() => toggle(group)}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Chevron open={open} />
            <span className="truncate font-medium text-ink-800">{label}</span>
          </span>{" "}
          <span className="tnum whitespace-nowrap text-right font-medium text-ink-900">
            {count}
          </span>
        </button>
        {open ? (
          <ul
            id={listId}
            className="scroll-thin mb-1 ml-1.5 mt-0.5 max-h-44 space-y-1 overflow-y-auto border-l border-rule pl-3 text-small text-ink-600"
          >
            {items}
          </ul>
        ) : null}
      </li>
    );
  };

  return (
    <section
      aria-label="Comparison with the quotation"
      className="mt-4 border-t border-rule pt-2"
    >
      {matches ? (
        <p className="flex items-center gap-1.5 text-small font-medium text-success-700">
          <CheckIcon />
          <span>Matches the quotation</span>
        </p>
      ) : (
        <ul>
          {row(
            "differences",
            "Field differences",
            differenceCount,
            comparison.differences.map((difference) => (
              <li key={`difference:${difference.key}`}>
                <span className="font-medium text-ink-800">
                  {difference.label}
                </span>
                <span className="sr-only"> — </span>
                <span className="block text-ink-500">
                  {"PO "}
                  <span className="tnum">{difference.poValue || "(empty)"}</span>
                  {" · Quotation "}
                  <span className="tnum">
                    {difference.sourceValue || "(empty)"}
                  </span>
                </span>
              </li>
            ))
          )}
          {row(
            "missing",
            "Quotation items not ordered",
            missingCount,
            comparison.missing.map((line) => {
              const label = sourceLabel(line);
              return (
                <li key={`missing:${label}`}>
                  <span className="tnum font-medium text-ink-800">{label}</span>
                  {` ${line.Description}`}
                </li>
              );
            })
          )}
          {row(
            "extra",
            "Extra lines",
            extraCount,
            comparison.extraLineNumbers.map((lineNumber) => (
              <li key={`extra:${lineNumber}`}>
                <span className="font-medium text-ink-800">
                  Line <span className="tnum">{lineNumber}</span>
                </span>
                {` ${lines[lineNumber - 1]?.description || "(no description)"}`}
              </li>
            ))
          )}
        </ul>
      )}
      <p className="mt-2 text-caption text-ink-500">
        For reports only — nothing to resolve before Final Save.
      </p>
    </section>
  );
}

/**
 * Issue #723: the quotation identity and its advisory comparison as one rail
 * card. The card is rendered inside the sticky rail on the page layout, or at
 * the top of the editor column when the view is rendered on its own.
 *
 * Memoized so selection gestures inside the standalone editor do not re-render
 * this static chrome (the reducer state and comparison are unchanged).
 */
export const PurchaseOrderSourceCard = memo(function PurchaseOrderSourceCard({
  sourceState,
  quoteNumber,
  sourceRevision,
  customerName,
  lines,
  quoteComparison,
  correcting = false,
  onLinkQuotation,
  className = "",
  initiallyOpenGroups = [],
}: PurchaseOrderSourceCardProps) {
  const linked = sourceState === "live";
  const title = `Revision ${sourceRevision} · ${customerName}`;

  return (
    <section
      data-tutorial="po-link"
      aria-label="Quotation link"
      className={`rounded-xl border border-rule bg-white p-4 shadow-card ${className}`}
    >
      <div className="flex min-h-7 items-center justify-between gap-3">
        <span className="text-micro font-medium uppercase tracking-[0.14em] text-ink-500">
          Quotation
        </span>
        {linked ? (
          !correcting && onLinkQuotation !== undefined ? (
            <Button
              size="xs"
              aria-label="Change"
              data-tutorial="po-link-button"
              onClick={onLinkQuotation}
            >
              Change
            </Button>
          ) : null
        ) : !correcting ? (
          <Button
            size="xs"
            variant="primary"
            aria-label="Link quotation"
            data-tutorial="po-link-button"
            onClick={onLinkQuotation}
            disabled={onLinkQuotation === undefined}
          >
            Link quotation
          </Button>
        ) : null}
      </div>

      {linked ? (
        <>
          <p className="tnum mt-2 truncate text-display font-semibold text-ink-950">
            {quoteNumber}
          </p>
          <p className="mt-0.5 truncate text-small text-ink-700" title={title}>
            <span className="text-ink-500">
              {"Revision "}
              <span className="tnum">{sourceRevision}</span>
              {" · "}
            </span>
            {customerName}
          </p>
        </>
      ) : (
        <>
          <p className="mt-3 text-title font-semibold text-ink-950">
            Not linked
          </p>
          {sourceState === "former" ? (
            <p className="mt-1 text-small text-ink-600">
              The previous source was removed.
            </p>
          ) : null}
          <p className="mt-1 text-caption text-ink-500">
            {PURCHASE_ORDER_LINK_REQUIRED_COPY}
          </p>
        </>
      )}

      {quoteComparison !== null ? (
        <ComparisonSection
          comparison={quoteComparison}
          lines={lines}
          initiallyOpen={initiallyOpenGroups}
        />
      ) : null}
    </section>
  );
});
