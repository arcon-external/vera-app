import { useState } from "react";
import { formatMoney, type CurrencyInfo } from "../format";
import { MAX_AGGREGATE_TITLE_LENGTH, sanitizeQuantityInput } from "../poAggregate";
import type { PurchaseOrderAggregateGroupState } from "../purchaseOrder";
import { Button, fieldClass } from "./ui";

/**
 * #654: one aggregate line's header, as the editor renders it above its child
 * display groups.
 *
 * It is presentation only. The total and unit price shown here are derived
 * from the child rows on every render; the header stores neither. There is no
 * cost, margin, variance, supplier or PPN input because an aggregate line has
 * no economics of its own (Story 42) and no quantity that allocates anything:
 * the display quantity and unit are the customer-facing "1 Lot" label.
 */
export interface PurchaseOrderAggregateHeaderProps {
  group: PurchaseOrderAggregateGroupState;
  /** 0-based position in the editor's headers; used only for unique labels. */
  index: number;
  /** The number of child display groups (a split package counts once). */
  childCount: number;
  /** The derived sum of the child nets; null when a child cannot be totalled. */
  totalMinor: number | null;
  /** round_half_away(total÷display qty); null when out of the safe range. */
  displayUnitPriceMinor: number | null;
  currency: CurrencyInfo;
  uomOptions: readonly { value: string; label: string }[];
  onChange: (
    patch: Partial<
      Pick<
        PurchaseOrderAggregateGroupState,
        "title" | "orderedQuantity" | "orderedUoM" | "showChildrenToCustomer"
      >
    >
  ) => void;
  onUngroup: () => void;
  /** Collapse state of the aggregate tree; omitted renders expanded. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** A childless orphan aggregate: red border and "Ungroup to clear". */
  invalid?: boolean;
}

function codePointLength(value: string): number {
  return Array.from(value).length;
}

export function PurchaseOrderAggregateHeader({
  group,
  index,
  childCount,
  totalMinor,
  displayUnitPriceMinor,
  currency,
  uomOptions,
  onChange,
  onUngroup,
  collapsed = false,
  onToggleCollapsed,
  invalid = false,
}: PurchaseOrderAggregateHeaderProps) {
  const [customerDisplayOpen, setCustomerDisplayOpen] = useState(false);
  const label = `aggregate line ${index + 1}`;
  const title = group.title.trim() === "" ? label : group.title.trim();
  const titleLength = codePointLength(group.title);
  const knownUnit = uomOptions.some((option) => option.value === group.orderedUoM);
  const displayRowId = `po-aggregate-display-${group.key}`;
  return (
    <div
      data-aggregate-header-card={group.key}
      data-invalid={invalid ? "true" : undefined}
      className={`px-3 py-2.5 ${
        invalid
          ? "rounded-lg border border-danger-300 bg-danger-50/40"
          : "border-b border-accent-200/70 bg-white/70"
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <button
          type="button"
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${title}`}
          aria-expanded={!collapsed}
          onClick={onToggleCollapsed}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-400 transition-colors duration-150 hover:bg-paper-muted hover:text-ink-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={`transition-transform duration-150 ease-out-quart ${
              collapsed ? "-rotate-90" : ""
            }`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        <span className="inline-flex shrink-0 items-center rounded border border-accent-200 bg-accent-50 px-1.5 py-0.5 text-micro font-semibold uppercase tracking-[0.08em] text-accent-700">
          Aggregate
        </span>

        <div className="flex min-w-[10rem] flex-1 items-center gap-1.5">
          <input
            id={`po-aggregate-title-${group.key}`}
            data-aggregate-title-input={group.key}
            aria-label={`Aggregate line ${index + 1} title`}
            className={`${fieldClass} min-w-0 flex-1`}
            value={group.title}
            maxLength={MAX_AGGREGATE_TITLE_LENGTH}
            placeholder="Combined items"
            onChange={(event) => onChange({ title: event.target.value })}
          />
          <span className="shrink-0 text-caption tabular-nums text-ink-400">
            {titleLength}/{MAX_AGGREGATE_TITLE_LENGTH}
          </span>
        </div>

        <span className="shrink-0 whitespace-nowrap text-caption text-ink-500">
          <span className="tnum tabular-nums">{childCount}</span>{" "}
          {childCount === 1 ? "item" : "items"} in this aggregate
        </span>

        <span
          data-aggregate-total={group.key}
          className="tnum shrink-0 whitespace-nowrap tabular-nums text-body font-semibold text-ink-950"
        >
          {totalMinor === null ? "—" : formatMoney(currency, totalMinor)}
        </span>

        <Button
          size="xs"
          variant="ghost"
          aria-expanded={customerDisplayOpen}
          aria-controls={displayRowId}
          onClick={() => setCustomerDisplayOpen((open) => !open)}
          className="shrink-0"
        >
          Customer display
        </Button>

        {invalid ? (
          <span className="shrink-0 text-caption font-medium text-danger-600">
            Ungroup to clear
          </span>
        ) : null}

        <Button
          size="xs"
          variant="secondary"
          aria-label={`Ungroup ${title}`}
          onClick={onUngroup}
          className="shrink-0"
        >
          Ungroup
        </Button>
      </div>

      <div
        id={displayRowId}
        data-customer-display=""
        hidden={!customerDisplayOpen}
        className="mt-2 rounded-lg border border-accent-100 bg-accent-50/30 p-2.5"
      >
        <div className="grid gap-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,8rem)_minmax(0,1fr)]">
          <label className="grid gap-1">
            <span className="text-caption font-medium text-ink-600">
              Display quantity
            </span>
            <input
              aria-label={`Aggregate line ${index + 1} display quantity`}
              inputMode="decimal"
              className={fieldClass}
              value={group.orderedQuantity}
              onChange={(event) =>
                onChange({ orderedQuantity: sanitizeQuantityInput(event.target.value) })
              }
              onPaste={(event) => {
                event.preventDefault();
                const raw = event.clipboardData?.getData("text") ?? "";
                onChange({ orderedQuantity: sanitizeQuantityInput(raw) });
              }}
            />
          </label>
          <label className="grid gap-1">
            <span className="text-caption font-medium text-ink-600">Unit</span>
            <select
              aria-label={`Aggregate line ${index + 1} display unit`}
              className={fieldClass}
              value={group.orderedUoM}
              onChange={(event) => onChange({ orderedUoM: event.target.value })}
            >
              {knownUnit ? null : (
                <option value={group.orderedUoM}>{group.orderedUoM}</option>
              )}
              {uomOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-1">
            <span className="text-caption font-medium text-ink-600">
              Unit price (derived)
            </span>
            <span
              data-aggregate-unit-price={group.key}
              className="tnum flex min-h-10 items-center whitespace-nowrap tabular-nums text-body text-ink-800"
            >
              {displayUnitPriceMinor === null
                ? "—"
                : formatMoney(currency, displayUnitPriceMinor)}
            </span>
          </div>
        </div>

        <p className="mt-2 text-caption text-ink-500">
          Display only — it does not change what was ordered.
        </p>

        <label className="mt-2 flex items-start gap-2 border-t border-rule/70 pt-2 text-caption text-ink-700">
          <input
            type="checkbox"
            role="switch"
            aria-label={`Show children to the customer for ${label}`}
            className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-rule-strong accent-accent-700"
            checked={group.showChildrenToCustomer}
            onChange={(event) =>
              onChange({ showChildrenToCustomer: event.target.checked })
            }
          />
          <span>
            Show items to customer
            <span className="block text-ink-500">
              Off prints the title and total only.
            </span>
          </span>
        </label>
      </div>
    </div>
  );
}
