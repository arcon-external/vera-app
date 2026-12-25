import { useState } from "react";
import { formatMoney, type CurrencyInfo } from "../format";
import { MAX_AGGREGATE_TITLE_LENGTH, sanitizeQuantityInput } from "../poAggregate";
import type { PurchaseOrderAggregateGroupState } from "../purchaseOrder";
import { PO_LINE_GRID } from "./poLineGrid";
import { RowMenu } from "./RowMenu";
import { RowGrip, useRowActions } from "./RowActions";
import type { RowActionSet } from "../rowActions";
import { Select } from "./Select";
import { fieldClass } from "./ui";

/**
 * #654: one aggregate line's header, as the editor renders it above its child
 * display groups.
 *
 * It is presentation only. The total and unit price shown here are derived
 * from the child rows on every render; the header stores neither. There is no
 * cost, margin, variance, supplier or PPN input because an aggregate line has
 * no economics of its own (Story 42) and no quantity that allocates anything:
 * the display quantity and unit are the customer-facing "1 Lot" label.
 *
 * #722: the main row sits on the shared PO_LINE_GRID so the collapse chevron
 * (lead column), the title block (description column), the customer-display
 * summary, the total and the overflow menu line up with the line rows below
 * it. Customer display and Ungroup live in the overflow menu; below @3xl the
 * header stacks into two lines.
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
  /**
   * #746: moves the whole aggregate block one place among the top-level
   * lines. Absent, the header offers no Move up / Move down.
   */
  onMove?: (direction: -1 | 1) => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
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
  onMove,
  canMoveUp = false,
  canMoveDown = false,
}: PurchaseOrderAggregateHeaderProps) {
  const [customerDisplayOpen, setCustomerDisplayOpen] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const label = `aggregate line ${index + 1}`;
  const title = group.title.trim() === "" ? label : group.title.trim();
  // The shared field class, tightened horizontally for the grid's narrow
  // title column where the Aggregate chip, input and item count share col 3.
  const titleFieldClass = fieldClass
    .replace("px-3", "px-2.5")
    .replace("py-2", "h-9 py-0");
  const titleLength = codePointLength(group.title);
  const knownUnit = uomOptions.some((option) => option.value === group.orderedUoM);
  const unitOptions = knownUnit
    ? uomOptions
    : [{ value: group.orderedUoM, label: group.orderedUoM }, ...uomOptions];
  const displayRowId = `po-aggregate-display-${group.key}`;
  const quantityDisplay = group.orderedQuantity.trim();
  const unitDisplay = group.orderedUoM.trim();
  const displaySummary =
    quantityDisplay === "" || unitDisplay === ""
      ? ""
      : `${quantityDisplay} ${unitDisplay} × ${
          displayUnitPriceMinor === null
            ? "—"
            : formatMoney(currency, displayUnitPriceMinor)
        }`;

  const menuItems = [
    {
      id: "customer-display",
      label: "Customer display…",
      expanded: customerDisplayOpen,
      controls: displayRowId,
      onSelect: () => setCustomerDisplayOpen((open) => !open),
    },
    {
      id: "ungroup",
      label: "Ungroup",
      ariaLabel: `Ungroup ${title}`,
      onSelect: onUngroup,
    },
  ];
  // #746: inside the editors the header takes the grip, the ring and the
  // hold like every row; its adds and Delete stay dimmed (an aggregate is
  // undone with Ungroup, never deleted). Outside a row-actions host (a
  // standalone render) it keeps its ⋯.
  const actionSet: RowActionSet = {
    label: title,
    moveUp:
      onMove === undefined
        ? undefined
        : { label: "Move up", ariaLabel: `Move ${title} up`, disabled: !canMoveUp, run: () => onMove(-1) },
    moveDown:
      onMove === undefined
        ? undefined
        : {
            label: "Move down",
            ariaLabel: `Move ${title} down`,
            disabled: !canMoveDown,
            run: () => onMove(1),
          },
    extras: menuItems,
  };
  const actions = useRowActions(`aggregate:${group.key}`, actionSet);
  const hosted = actions.host !== null;

  const itemCount = (
    <>
      <span className="tnum tabular-nums">{childCount}</span>{" "}
      {childCount === 1 ? "item" : "items"}
    </>
  );

  return (
    <div
      {...actions.rowProps}
      data-aggregate-header-card={group.key}
      data-invalid={invalid ? "true" : undefined}
      className={`group/row relative px-4 py-3 ${
        invalid
          ? "rounded-lg border border-danger-300 bg-danger-50/40"
          : "border-b border-accent-100"
      }`}
    >
      {hosted ? (
        <div className="absolute left-0 top-3">
          <RowGrip label={title} set={actionSet} handle={actions.handle} />
        </div>
      ) : null}
      <div
        data-aggregate-main-row=""
        className={`flex flex-wrap items-start gap-x-2 gap-y-2 ${PO_LINE_GRID}`}
      >
        <button
          type="button"
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${title}`}
          aria-expanded={!collapsed}
          onClick={onToggleCollapsed}
          className="order-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-500 transition-colors duration-150 hover:bg-accent-100 hover:text-ink-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 @3xl:col-start-1 @3xl:row-start-1 @3xl:mt-1.5 @3xl:justify-self-start"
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

        <div
          data-aggregate-title-slot=""
          className="order-2 flex min-w-0 flex-1 flex-wrap items-center gap-2 @3xl:col-start-2 @3xl:row-start-1 @3xl:flex-nowrap"
        >
          <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-accent-200 bg-white px-2 text-caption font-medium text-accent-800">
            <span aria-hidden="true" data-aggregate-sigma="" className="text-accent-600">
              Σ
            </span>
            Aggregate
          </span>
          <input
            id={`po-aggregate-title-${group.key}`}
            data-aggregate-title-input={group.key}
            aria-label={`Aggregate line ${index + 1} title`}
            className={`${titleFieldClass} order-last min-w-0 basis-full @3xl:order-none @3xl:basis-auto @3xl:flex-1`}
            value={group.title}
            maxLength={MAX_AGGREGATE_TITLE_LENGTH}
            placeholder="Combined items"
            onChange={(event) => onChange({ title: event.target.value })}
            onFocus={() => setTitleFocused(true)}
            onBlur={() => setTitleFocused(false)}
          />
          <span
            className={`shrink-0 whitespace-nowrap text-caption text-ink-500${
              titleFocused ? "" : " @3xl:hidden"
            }`}
          >
            <span className="@3xl:hidden">{itemCount}</span>
            {titleFocused ? (
              <span className="tnum tabular-nums text-ink-400">
                <span className="@3xl:hidden">{" · "}</span>
                {titleLength}/{MAX_AGGREGATE_TITLE_LENGTH}
              </span>
            ) : null}
          </span>
        </div>

        {/* #747: the shared portal menu: above the page, flips upward,
            Esc/outside/scroll/resize close it and focus returns to ⋯.
            #746: only outside a row-actions host; inside, the grip holds it. */}
        {hosted ? null : (
          <div className="order-3 -mt-1 inline-flex shrink-0 @3xl:col-start-7 @3xl:row-start-1 @3xl:mt-0 @3xl:h-9 @3xl:items-center @3xl:justify-self-end">
            <RowMenu label={title} items={menuItems} />
          </div>
        )}

        <div className="order-4 flex basis-full items-center justify-between gap-3 pl-8 @3xl:contents">
          {/* At grid widths the item count moves out of the title column so
              the title keeps its width; it reads with the display summary. */}
          <span className="flex min-w-0 items-center gap-1.5 text-caption text-ink-500 @3xl:col-start-3 @3xl:col-end-6 @3xl:row-start-1 @3xl:h-9 @3xl:justify-end @3xl:pr-2.5">
            <span className="hidden shrink-0 whitespace-nowrap @3xl:inline">
              {itemCount}
            </span>
            {displaySummary === "" ? null : (
              <span aria-hidden="true" className="hidden text-ink-300 @3xl:inline">
                ·
              </span>
            )}
            <span
              data-aggregate-display-summary={group.key}
              className="min-w-0 truncate whitespace-nowrap tabular-nums"
            >
              {displaySummary}
            </span>
          </span>
          <span
            data-aggregate-total={group.key}
            className="tnum shrink-0 whitespace-nowrap text-right text-body font-semibold tabular-nums text-ink-900 @3xl:col-start-6 @3xl:row-start-1 @3xl:leading-9"
          >
            {totalMinor === null ? "—" : formatMoney(currency, totalMinor)}
          </span>
        </div>
        {invalid ? (
          <span className="order-5 basis-full pl-8 text-caption font-medium text-danger-600 @3xl:col-start-2 @3xl:col-end-7 @3xl:row-start-2 @3xl:pl-0">
            Ungroup to clear
          </span>
        ) : null}
      </div>

      <div
        id={displayRowId}
        data-customer-display=""
        hidden={!customerDisplayOpen}
        className="mt-3 rounded-lg border border-accent-100 bg-white p-3 @3xl:ml-[56px] @3xl:mr-[44px]"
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
          <div className="grid gap-1">
            <span className="text-caption font-medium text-ink-600">Unit</span>
            <Select
              ariaLabel={`Aggregate line ${index + 1} display unit`}
              value={group.orderedUoM}
              options={unitOptions}
              onChange={(value) => onChange({ orderedUoM: String(value) })}
            />
          </div>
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
            className="mt-0.5 size-4 shrink-0 rounded border-rule-strong accent-accent-700"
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
