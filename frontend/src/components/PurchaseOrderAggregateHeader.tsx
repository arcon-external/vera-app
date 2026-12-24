import { useEffect, useId, useRef, useState } from "react";
import { formatMoney, type CurrencyInfo } from "../format";
import { MAX_AGGREGATE_TITLE_LENGTH, sanitizeQuantityInput } from "../poAggregate";
import type { PurchaseOrderAggregateGroupState } from "../purchaseOrder";
import { PO_LINE_GRID } from "./poLineGrid";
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
 * #722: the main row sits on the shared PO_LINE_GRID so the collapse chevron,
 * the Σ marker, the title block, the customer-display summary, the total and
 * the overflow menu line up with the line rows. Customer display and Ungroup
 * live in the overflow menu; below @3xl the header stacks as a compact card.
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
  const [titleFocused, setTitleFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const firstMenuItemRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const label = `aggregate line ${index + 1}`;
  const title = group.title.trim() === "" ? label : group.title.trim();
  // The shared field class, tightened horizontally for the grid's narrow
  // title column where the Aggregate chip, input and item count share col 3.
  const titleFieldClass = fieldClass
    .replace("px-3", "px-1.5")
    .replace("text-body", "text-small");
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

  useEffect(() => {
    if (!menuOpen) return;
    firstMenuItemRef.current?.focus();
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node) !== true) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menuOpen]);

  const closeMenuToTrigger = () => {
    setMenuOpen(false);
    menuTriggerRef.current?.focus();
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenuToTrigger();
      return;
    }
    if (event.key === "Tab") {
      setMenuOpen(false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const items = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ??
          []
      );
      if (items.length === 0) return;
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = (current + step + items.length) % items.length;
      items[next]?.focus();
    }
  };

  return (
    <div
      data-aggregate-header-card={group.key}
      data-invalid={invalid ? "true" : undefined}
      className={`px-4 py-2.5 ${
        invalid
          ? "rounded-lg border border-danger-300 bg-danger-50/40"
          : "border-b border-accent-200/70 bg-white/70"
      }`}
    >
      <div
        data-aggregate-main-row=""
        className={`flex flex-wrap items-center gap-x-2 gap-y-1.5 ${PO_LINE_GRID}`}
      >
        <button
          type="button"
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${title}`}
          aria-expanded={!collapsed}
          onClick={onToggleCollapsed}
          className="order-1 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-400 transition-colors duration-150 hover:bg-paper-muted hover:text-ink-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 @3xl:col-start-1 @3xl:row-start-1 @3xl:h-6 @3xl:w-6 @3xl:justify-self-center"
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

        <span
          aria-hidden="true"
          data-aggregate-sigma=""
          className="order-2 inline-flex shrink-0 items-center justify-center text-small font-semibold text-ink-300 @3xl:col-start-2 @3xl:row-start-1 @3xl:justify-self-center"
        >
          Σ
        </span>

        <div
          data-aggregate-title-slot=""
          className="order-4 flex min-w-0 basis-full flex-wrap items-center gap-x-1 gap-y-1 @3xl:col-start-3 @3xl:row-start-1"
        >
          <span className="inline-flex h-6 shrink-0 items-center rounded border border-accent-200 bg-accent-50 px-0.5 text-micro font-semibold uppercase tracking-normal text-accent-700">
            Aggregate
          </span>
          <input
            id={`po-aggregate-title-${group.key}`}
            data-aggregate-title-input={group.key}
            aria-label={`Aggregate line ${index + 1} title`}
            className={`${titleFieldClass} min-w-0 flex-1 @3xl:min-w-24`}
            value={group.title}
            maxLength={MAX_AGGREGATE_TITLE_LENGTH}
            placeholder="Combined items"
            onChange={(event) => onChange({ title: event.target.value })}
            onFocus={() => setTitleFocused(true)}
            onBlur={() => setTitleFocused(false)}
          />
          <span className="shrink-0 whitespace-nowrap text-caption text-ink-500">
            <span className="tnum tabular-nums">{childCount}</span>{" "}
            {childCount === 1 ? "item" : "items"}
          </span>
          {titleFocused ? (
            <span className="shrink-0 text-caption tabular-nums text-ink-400">
              {titleLength}/{MAX_AGGREGATE_TITLE_LENGTH}
            </span>
          ) : null}
          {invalid ? (
            <span className="shrink-0 basis-full whitespace-nowrap text-caption font-medium text-danger-600">
              Ungroup to clear
            </span>
          ) : null}
        </div>

        <div
          ref={menuRef}
          className="relative order-3 ml-auto inline-flex shrink-0 @3xl:col-start-8 @3xl:row-start-1 @3xl:ml-0 @3xl:justify-self-end"
          onKeyDown={onMenuKeyDown}
        >
          <button
            ref={menuTriggerRef}
            type="button"
            aria-label={`More actions for ${title}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? menuId : undefined}
            onClick={() => setMenuOpen((open) => !open)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (menuOpen) firstMenuItemRef.current?.focus();
                else setMenuOpen(true);
              }
            }}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-ink-500 transition-colors duration-150 hover:bg-paper-muted hover:text-ink-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
          >
            <span aria-hidden="true" className="text-lead leading-none">
              ⋯
            </span>
          </button>
          {menuOpen ? (
            <div
              id={menuId}
              role="menu"
              aria-label={`More actions for ${title}`}
              className="absolute right-0 top-full z-50 mt-1 w-48 rounded-lg border border-rule bg-white py-1 shadow-pop"
            >
              <button
                ref={firstMenuItemRef}
                type="button"
                role="menuitem"
                aria-expanded={customerDisplayOpen}
                aria-controls={displayRowId}
                onClick={() => {
                  setMenuOpen(false);
                  setCustomerDisplayOpen((open) => !open);
                  menuTriggerRef.current?.focus();
                }}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-small text-ink-700 transition-colors duration-100 hover:bg-paper-muted focus-visible:bg-paper-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/40"
              >
                Customer display…
              </button>
              <button
                type="button"
                role="menuitem"
                aria-label={`Ungroup ${title}`}
                onClick={() => {
                  setMenuOpen(false);
                  onUngroup();
                }}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-small text-ink-700 transition-colors duration-100 hover:bg-paper-muted focus-visible:bg-paper-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/40"
              >
                Ungroup
              </button>
            </div>
          ) : null}
        </div>

        <div className="order-5 flex basis-full flex-wrap items-center justify-between gap-x-3 gap-y-1 @3xl:contents">
          <span
            data-aggregate-display-summary={group.key}
            className="min-w-0 whitespace-nowrap text-caption tabular-nums text-ink-500 @3xl:col-start-4 @3xl:col-end-7 @3xl:row-start-1 @3xl:text-right"
          >
            {displaySummary}
          </span>
          <span
            data-aggregate-total={group.key}
            className="tnum shrink-0 whitespace-nowrap text-right text-body font-semibold tabular-nums text-ink-950 @3xl:col-start-7 @3xl:row-start-1 @3xl:justify-self-end"
          >
            {totalMinor === null ? "—" : formatMoney(currency, totalMinor)}
          </span>
        </div>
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
