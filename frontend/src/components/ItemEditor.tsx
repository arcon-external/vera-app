import { Fragment, memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { loadBindings, matchShortcut } from "../shortcuts";
import { isEditableTarget } from "../selectionKeys";
import { Button } from "./ui";
import { DescriptionField } from "./DescriptionField";
import {
  applyDiscount,
  applyMargin,
  blendedMargin,
  formatMoney,
  formatMoneyInput,
  MAX_DISCOUNT_PERCENT,
  MAX_MARGIN_PERCENT,
  parseIntOrZero,
  parseMoneyInput,
  type CurrencyInfo,
} from "../format";
import {
  purchaseOrderVarianceBadges,
  formatQuantityScaled,
  type PurchaseOrderVarianceBadge,
} from "../purchaseOrder";
import { sanitizeQuantityInput } from "../poAggregate";
import { boughtLeafKey } from "../quotationItemIdentity";
import {
  lineRowKey,
  subRowKey,
  subSubRowKey,
  type RowSelectionState,
} from "../selectionTree";
import {
  QUOTE_LINE_GRID,
  QUOTE_LINE_WIDE_SPAN,
} from "./quoteLineGrid";
import {
  PO_LINE_DESCRIPTION_INSET,
  PO_LINE_GRID,
  PO_LINE_META_SPAN,
  PO_LINE_WIDE_SPAN,
} from "./poLineGrid";

// The IDR entry, transcribed field-for-field from
// backend/currency/currency.go. This is the prop default only -- the live
// entry always arrives from the caller -- not a catalogue mirror.
const IDR_ENTRY: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

/**
 * Parses one money keystroke into the stored minor-unit digit string, using
 * the live profile currency's own separators and exponent.
 *
 * Pure digit typing stays in minor-unit digits (the stored semantic
 * computePricing parses with parseIntOrZero): routing it through
 * parseMoneyInput's major-unit semantics would 100x every keystroke --
 * typing "5" would store 500 instead of 5. Text carrying the entry's
 * separators or symbol is half-typed major-unit input ("15.5"), pasted
 * grouping ("15,000") or fed-back formatted output ("$1,500.00"), parsed
 * with major-unit semantics so it displays correctly. Unparseable
 * separator text falls back to its digits (the old strip behaviour) rather
 * than zeroing what the user typed; text with no digits at all stores ""
 * so a half-typed field renders empty, never a silently wrong number.
 */
export function parseMoneyKeystroke(entry: CurrencyInfo, raw: string): string {
  if (raw === "") return "";
  const text = raw.replace(/\u00a0/g, " ");
  const carriesMoneyMark =
    text.includes(entry.decimalSep) ||
    text.includes(entry.groupSep) ||
    (entry.symbol !== "" && text.includes(entry.symbol));
  if (!carriesMoneyMark) return raw.replace(/[^0-9]/g, "");
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits === "") return "";
  const parsed = parseMoneyInput(entry, raw);
  if (parsed === 0 && digits.replace(/0/g, "") !== "") return digits;
  return String(parsed);
}

/** One priced sub-item of a main item. */
export interface EditorSubItem {
  id: number;
  /**
   * #648: the sub-item's stable allocation identity. A purchase order names
   * its bought quantity by this number, so it never follows position: removing
   * an earlier sub-item or reordering the list leaves it alone. 0 means "not
   * numbered yet", the shape a component default has before the editor assigns
   * one.
   */
  no: number;
  description: string;
  qty: string;
  uom: string;
  unitCost: string;
  marginEnabled: boolean;
  marginPercent: string;
  /** The sub-item's own discount, exactly as the parent line's. */
  discountEnabled: boolean;
  discountPercent: string;
  /** Detail lines under the sub-item: plain text with no values of their own. */
  bullets: string[];
  /** #653: the quotation baseline and remaining quantity for variance badges. */
  quotedUnitPriceMinor?: number | null;
  remainingQuantityScaled?: number | null;
}

export interface EditorItem {
  key: number;
  /**
   * #648: the line's stable allocation identity, matching the revision's
   * `ItemNo`. A purchase order names its bought quantity by this number, so it
   * must survive removal and reordering and never be reused. 0 means "not
   * numbered yet" -- a component default before the editor assigns one.
   */
  no: number;
  /**
   * #648: the per-line high-water mark for sub-item numbers. It is stored on
   * the line rather than derived from the sub-items so removing the last
   * sub-item cannot release its number for a different product.
   */
  nextSubNo?: number;
  description: string;
  /**
   * Description bullets for a plain line. They convert into priced sub-items
   * when the line is split, which is why both fields exist side by side.
   */
  bullets: string[];
  qty: string;
  uom: string;
  unitPrice: string;
  marginEnabled: boolean;
  marginPercent: string;
  /**
   * The row's own discount, taken off the marginalised price. Same shape as
   * the margin above and for the same reason: a line that needs 15% off and a
   * line that needs none are different lines.
   */
  discountEnabled: boolean;
  discountPercent: string;
  /** The priced composition. Empty means a plain line. */
  subItems: EditorSubItem[];
  /**
   * Customer copy choice: true prices every sub-item beneath a title parent,
   * false leaves the full price on the main item and prints the sub-items as
   * unbilled scope lines. The pricing is identical either way.
   */
  showSubPrices: boolean;
  /** #653: the quotation baseline and remaining quantity for variance badges. */
  quotedUnitPriceMinor?: number | null;
  remainingQuantityScaled?: number | null;
}

/** Builds one empty priced sub-item with its stable id. The unit is the
 *  company's canonical unit, passed in by the caller (#337): there is no
 *  hardcoded "Lot" default any more, because a company may have removed that
 *  unit or set a different canonical one. */
export function newSubItem(
  id: number,
  description = "",
  uom = "",
  no = 0
): EditorSubItem {
  return {
    id,
    // #648: an unnumbered sub-item unless the caller hands over the line's
    // next stable number. The quotation editor does; a bare fixture does not.
    no,
    description,
    qty: "1",
    uom,
    unitCost: "",
    marginEnabled: false,
    marginPercent: "0",
    discountEnabled: false,
    discountPercent: "0",
    bullets: [],
  };
}

/** The sell price of one sub-item unit, mirroring the backend's truncation. */
export function subItemSellUnit(sub: EditorSubItem): number {
  return applyDiscount(
    applyMargin(
      parseIntOrZero(sub.unitCost),
      parseIntOrZero(sub.marginPercent),
      sub.marginEnabled
    ),
    parseIntOrZero(sub.discountPercent),
    sub.discountEnabled
  );
}

/**
 * A PO quantity is a decimal with up to four places; a quotation quantity is a
 * whole count. Scaling first and dividing once keeps the line total on the
 * same arithmetic the store uses, including its half-away-from-zero rounding.
 */
function scaledQuantity(raw: string): number {
  const value = Number(raw.replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 10000);
}

function quantityTimes(unitMinor: number, rawQty: string): number {
  const scaled = scaledQuantity(rawQty);
  const product = BigInt(scaled) * BigInt(unitMinor);
  const divisor = 10000n;
  const quotient = product / divisor;
  const remainder = product % divisor;
  const rounded = remainder * 2n >= divisor ? quotient + 1n : quotient;
  return Number(rounded);
}

/** One inline PO variance badge set. The text and tone come from the pure
 *  rule in purchaseOrder.ts; this only paints them. */
function VarianceBadges({ badges }: { badges: PurchaseOrderVarianceBadge[] }) {
  if (badges.length === 0) return null;
  return (
    <>
      {badges.map((badge) => (
        <span
          key={badge.kind}
          data-variance-badge={badge.kind}
          className={`tnum inline-flex h-6 items-center whitespace-nowrap rounded-md border px-2 text-caption tabular-nums ${
            badge.tone === "danger"
              ? "border-danger-300 bg-danger-50 text-danger-700"
              : badge.tone === "positive"
                ? "border-success-300 bg-success-50 text-success-700"
                : "border-rule bg-paper-subtle text-ink-600"
          }`}
        >
          {badge.label}
        </span>
      ))}
    </>
  );
}

/**
 * #648: how much of this line a purchase order already bought. The number
 * comes from the quotation's availability answer only -- no answer, or no
 * entry for the leaf, paints nothing. A fabricated "Bought 0" would read as a
 * confirmed empty purchase history, which is a different fact from "we could
 * not ask".
 */
function BoughtBadge({
  quantityScaled,
  what,
}: {
  quantityScaled: number | undefined;
  what: string;
}) {
  if (quantityScaled === undefined || quantityScaled <= 0) return null;
  const quantity = formatQuantityScaled(quantityScaled);
  return (
    <span
      data-bought-badge=""
      title={`${quantity} already bought on a purchase order against this ${what}. The number is kept, so the bought history stays with this product even if the row moves or is removed.`}
      className="tnum inline-flex h-6 items-center whitespace-nowrap rounded-md border border-rule bg-paper-subtle px-2 text-caption tabular-nums text-ink-600"
    >
      {`Bought ${quantity}`}
    </span>
  );
}

/** The line rollup: cost, sell, and the blended margin between them. */
export function subItemsRollup(subItems: EditorSubItem[]): {
  cost: number;
  sell: number;
  margin: { percent: number; approx: boolean };
} {
  let cost = 0;
  let sell = 0;
  for (const sub of subItems) {
    cost += quantityTimes(parseIntOrZero(sub.unitCost), sub.qty);
    sell += quantityTimes(subItemSellUnit(sub), sub.qty);
  }
  return { cost, sell, margin: blendedMargin(cost, sell) };
}

/**
 * Renders the line's overall margin exactly as the rule wants it: a whole
 * percent as-is, anything else rounded half-up and prefixed with ≈. "Overall"
 * because it is the margin of the summed money, not any single sub-item's.
 */
export function blendedMarginLabel(margin: {
  percent: number;
  approx: boolean;
}): string {
  return `${margin.approx ? "≈" : ""}${margin.percent}% overall`;
}

/** The line fields a PO commits to its reconciliation session on blur. */
export type EditorLineField =
  | "description"
  | "uom"
  | "quantity"
  | "unitPrice"
  | "discount";

export type ItemTone = "error" | "warning" | "matched";
export type ItemField = "description" | "quantity" | "unitPrice" | "uom";
export type ItemFieldError = (
  item: EditorItem,
  sub: EditorSubItem | null,
  field: ItemField
) => string | null;

interface ItemEditorProps {
  items: EditorItem[];
  /** The live profile currency: money inputs display and parse in it. Qty
   * and percent fields are counts, not money, and stay digit-stripped. */
  currency?: CurrencyInfo;
  uomOptions: readonly { value: string; label: string }[];
  /** Text the UoM selects show while `uomOptions` is still empty (the served
   *  list is loading or failed to load). Kept honest rather than rendering a
   *  stale list or a "(not recognised)" that would look like a stored fault. */
  uomPendingLabel?: string;
  /** Quotation keeps margin and sub-items; the PO hides them and keeps the
   *  same container, rows, description input, discounts and footer. */
  mode?: "quotation" | "purchase-order";
  /** Optional row metadata (a source-match badge and its control). Rendered
   *  under the description line so ItemEditor stays unaware of POs. */
  renderItemMeta?: (item: EditorItem, index: number) => React.ReactNode;
  /** Optional content rendered directly after one row, used by the PO editor
   *  to place a quotation ghost under the line it belongs to. */
  renderAfterItem?: (item: EditorItem, index: number) => React.ReactNode;
  /**
   * #654: the aggregate presentation key of one display group; "" means it
   * stands on its own. Present only on a grouped-capable PO editor. When this
   * and `renderAggregateHeader` are both absent, every row renders exactly as
   * it always has (the quotation editor passes neither).
   */
  aggregateKeyOf?: (item: EditorItem) => string;
  /**
   * #654: the header rendered once before the consecutive rows sharing one
   * aggregate key. The header owns its own controls; the wrapper stops its
   * keydowns so typing a title or quantity cannot move the line grid focus.
   */
  renderAggregateHeader?: (key: string, items: EditorItem[]) => React.ReactNode;
  /** Optional sub-item metadata, rendered under the sub-item description. */
  renderSubItemMeta?: (
    item: EditorItem,
    sub: EditorSubItem,
    index: number,
    subIndex: number
  ) => React.ReactNode;
  /** The quotation can convert a split line back to a plain one. The PO
   *  hides it because the sub-items are matched customer lines; merging them
   *  would discard prices the customer's order carries. */
  allowMergeSubItems?: boolean;
  /**
   * Issue #607: render the Quotation tour's stable first-line anchors. Only
   * the tour's practice editor sets this, so the real editor and the PO ghosts
   * stay unmarked.
   */
  tutorialAnchors?: boolean;
  /**
   * #580: a PO draft may be emptied, so the last line is removable there.
   * Quotation mode keeps its at-least-one-line guard by leaving this false.
   */
  allowEmpty?: boolean;
  /** Optional reconciliation hooks. The quotation leaves them absent; the PO
   *  commits one line field on blur and records focus for Final Save. */
  onLineFieldFocus?: (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => void;
  onLineFieldBlur?: (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => void;
  /** The discount switch does not blur, so its new state commits explicitly. */
  onLineDiscountCommit?: (
    itemKey: number,
    enabled: boolean,
    percent: string,
    subId?: number
  ) => void;
  /**
   * #648: bought quantities by stable leaf key (`boughtLeafKey`), read from
   * the edited quotation's availability answer. Absent means "no answer":
   * every badge stays hidden rather than claiming nothing was bought.
   */
  boughtQuantities?: ReadonlyMap<string, number>;
  /** A select commits its NEW value immediately; blur would read the previous
   *  render because React has not applied the change yet. */
  onLineSelectCommit?: (
    itemKey: number,
    field: EditorLineField,
    value: string,
    subId?: number
  ) => void;
  onAddItem: () => void;
  onRemoveItem: (key: number) => void;
  onChange: (
    key: number,
    field: keyof EditorItem,
    value: string | string[] | boolean
  ) => void;
  onAddBullet: (key: number) => void;
  onRemoveBullet: (key: number, bulletIndex: number) => void;
  onBulletChange: (key: number, bulletIndex: number, value: string) => void;
  /** Converts the line: description bullets become sub-items, Qty 1 / Lot. */
  onEnableSubItems: (key: number) => void;
  /** Reverts the line: sub-item descriptions return as description bullets. */
  onDisableSubItems: (key: number) => void;
  onAddSubRow: (key: number) => void;
  onRemoveSubRow: (key: number, subId: number) => void;
  onPatchSubRow: (
    key: number,
    subId: number,
    patch: Partial<EditorSubItem>
  ) => void;
  onMoveSubRow: (key: number, subId: number, direction: -1 | 1) => void;
  /** Optional: purchase orders have no paste, so they omit it and no paste field renders. */
  onPasteSubRows?: (
    key: number,
    event: React.ClipboardEvent<HTMLTextAreaElement>
  ) => void;
  onAddSubBullet: (key: number, subId: number) => void;
  onRemoveSubBullet: (
    key: number,
    subId: number,
    bulletIndex: number
  ) => void;
  onSubBulletChange: (
    key: number,
    subId: number,
    bulletIndex: number,
    value: string
  ) => void;
  onPasteItems?: (key: number, event: React.ClipboardEvent<HTMLElement>) => void;
  /** Display-group keys (EditorItem.key) currently selected. */
  selectedItemKeys?: ReadonlySet<number>;
  /**
   * #747: tree selection. Each row's state by its selectionTree key (lines,
   * sub-items, sub-sub-items): "checked" or "mixed". With `onRowSelect` set,
   * sub-items and sub-sub-items get their own checkboxes and row clicks too.
   */
  rowSelection?: ReadonlyMap<string, RowSelectionState>;
  onRowSelect?: (
    rowKey: string,
    gesture: { shift: boolean; toggle: boolean }
  ) => void;
  /** Pointer/keyboard selection gesture on a row's rail or background. */
  onItemSelect?: (
    itemKey: number,
    index: number,
    gesture: { shift: boolean; toggle: boolean }
  ) => void;
  /** Row tone: red for blocking problems, amber for advisory, green when matched to the quotation. */
  itemTone?: (item: EditorItem) => ItemTone | undefined;
  /** Per-field error text for a plain line or a sub-item row; null = valid. */
  fieldError?: ItemFieldError;
  /** Aggregate keys whose children are collapsed. */
  collapsedAggregateKeys?: ReadonlySet<string>;
  onToggleAggregate?: (key: string) => void;
}

export function ItemEditor({
  items,
  currency = IDR_ENTRY,
  uomOptions,
  uomPendingLabel,
  mode = "quotation",
  renderItemMeta,
  renderAfterItem,
  renderSubItemMeta,
  aggregateKeyOf,
  renderAggregateHeader,
  allowMergeSubItems = true,
  tutorialAnchors = false,
  allowEmpty = false,
  onLineFieldFocus,
  onLineFieldBlur,
  onLineDiscountCommit,
  onLineSelectCommit,
  boughtQuantities,
  onAddItem,
  onRemoveItem,
  onChange,
  onAddBullet,
  onRemoveBullet,
  onBulletChange,
  onEnableSubItems,
  onDisableSubItems,
  onAddSubRow,
  onRemoveSubRow,
  onPatchSubRow,
  onMoveSubRow,
  onPasteSubRows,
  onAddSubBullet,
  onRemoveSubBullet,
  onSubBulletChange,
  onPasteItems,
  selectedItemKeys,
  rowSelection,
  onRowSelect,
  onItemSelect,
  itemTone,
  fieldError,
  collapsedAggregateKeys,
  onToggleAggregate,
}: ItemEditorProps) {
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const purchaseOrder = mode === "purchase-order";
  const selectionActive = (selectedItemKeys?.size ?? 0) > 0;
  // #740: quotation lines are selectable too, when the owner wires selection.
  const selectionEnabled =
    onItemSelect !== undefined ||
    selectedItemKeys !== undefined ||
    onRowSelect !== undefined;
  const subSelectionEnabled = onRowSelect !== undefined;
  const treeSelectionActive = rowSelection !== undefined && rowSelection.size > 0;

  // #747: one stable select callback for every row, so a memoized row only
  // re-renders when its own selection view changes.
  const selectHandlers = useRef({ onRowSelect, onItemSelect });
  selectHandlers.current = { onRowSelect, onItemSelect };
  const selectRow = useCallback(
    (rowKey: string, index: number, gesture: { shift: boolean; toggle: boolean }) => {
      const { onRowSelect: tree, onItemSelect: flat } = selectHandlers.current;
      if (tree !== undefined) {
        tree(rowKey, gesture);
        return;
      }
      if (flat !== undefined && rowKey.startsWith("item:")) {
        flat(Number(rowKey.slice(5)), index, gesture);
      }
    },
    []
  );
  const viewCache = useRef(new Map<number, { sig: string; view: SubSelectionView }>());
  const lineStateOf = (item: EditorItem): RowSelectionState | undefined =>
    rowSelection !== undefined
      ? rowSelection.get(lineRowKey(item.key))
      : selectedItemKeys?.has(item.key)
        ? "checked"
        : undefined;
  const subViewOf = (item: EditorItem): SubSelectionView | undefined => {
    if (!subSelectionEnabled || item.subItems.length === 0) return undefined;
    const states = rowSelection;
    let sig = "";
    for (const sub of item.subItems) {
      sig += `${sub.id}=${states?.get(subRowKey(item.key, sub.id)) ?? ""}[`;
      sub.bullets.forEach((_, index) => {
        sig += `${states?.get(subSubRowKey(item.key, sub.id, index)) ?? ""},`;
      });
      sig += "]";
    }
    const cached = viewCache.current.get(item.key);
    if (cached !== undefined && cached.sig === sig) return cached.view;
    const view: SubSelectionView = new Map(
      item.subItems.map((sub) => [
        sub.id,
        {
          state: states?.get(subRowKey(item.key, sub.id)),
          bullets: sub.bullets.map((_, index) =>
            states?.get(subSubRowKey(item.key, sub.id, index))
          ),
        },
      ])
    );
    viewCache.current.set(item.key, { sig, view });
    return view;
  };

  const filledLines = useMemo(
    () =>
      items.filter(
        (item) =>
          item.description.trim() !== "" ||
          item.bullets.some((line) => line.trim() !== "") ||
          item.subItems.some((sub) => sub.description.trim() !== "")
      ).length,
    [items]
  );

  const marginedLines = useMemo(
    () => items.filter((item) => item.subItems.length === 0 && item.marginEnabled).length,
    [items]
  );

  const itemizedLines = useMemo(
    () => items.filter((item) => item.subItems.length > 0).length,
    [items]
  );
  const discountedLines = useMemo(
    () => items.filter((item) =>
      item.subItems.length > 0
        ? item.subItems.some((sub) => sub.discountEnabled)
        : item.discountEnabled
    ).length,
    [items]
  );

  // Excel-style grid navigation: arrows move between cells, Tab/Enter
  // advance (Shift reverses), edges clamp. The six main cells take part --
  // description, UoM, qty, unit price, margin, discount;
  // description-bullet and sub-item inputs keep native keys. Bindings
  // reload per keydown so Settings edits apply without a reload.
  const gridRef = useRef<HTMLDivElement>(null);
  const focusCell = (row: number, col: number): boolean => {
    const container = gridRef.current;
    if (!container) return false;
    const order = col <= 2 ? [col] : [col, col - 1, col + 1, col - 2, col + 2];
    for (const candidate of order) {
      if (candidate < 0 || candidate > 5) continue;
      const el = container.querySelector(
        `[data-grid-cell][data-grid-row="${row}"][data-grid-col="${candidate}"]:not([disabled])`
      );
      if (el instanceof HTMLElement) {
        el.focus();
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          el.select();
        }
        return true;
      }
    }
    return false;
  };
  const gridKeyDown = (event: React.KeyboardEvent) => {
    const container = gridRef.current;
    if (!container) return;
    const cell = (event.target as HTMLElement).closest?.(
      "[data-grid-cell]"
    ) as HTMLElement | null;
    if (!cell || !container.contains(cell)) return;
    const row = Number(cell.dataset.gridRow ?? 0);
    const col = Number(cell.dataset.gridCol ?? 0);
    const native = event.nativeEvent;
    let action = matchShortcut(native, loadBindings(), "grid");
    // Fixed Excel keys: Enter moves down, Shift+Enter up. Enter on a
    // dropdown keeps its native open-the-list behavior.
    if (
      !action &&
      native.key === "Enter" &&
      !native.metaKey &&
      !native.ctrlKey &&
      !native.altKey &&
      cell.tagName !== "SELECT"
    ) {
      action = native.shiftKey ? "gridUp" : "gridDown";
    }
    if (!action) {
      // Esc always lands back on the row's description cell.
      if (native.key === "Escape") focusCell(row, 0);
      return;
    }
    const lastRow = items.length - 1;
    switch (action) {
      case "gridUp":
        if (row > 0) {
          event.preventDefault();
          focusCell(row - 1, col);
        }
        return;
      case "gridDown":
        if (row < lastRow) {
          event.preventDefault();
          focusCell(row + 1, col);
        }
        return;
      case "gridLeft":
      case "gridEnterBack":
        event.preventDefault();
        if (col > 0) focusCell(row, col - 1);
        else if (row > 0) focusCell(row - 1, 5);
        return;
      case "gridRight":
      case "gridEnter":
        event.preventDefault();
        if (col < 5) focusCell(row, col + 1);
        else if (row < lastRow) focusCell(row + 1, 0);
        return;
      default:
        return;
    }
  };

  // #654: one row plus its optional ghost; the same node whether it is flat or
  // inside an aggregate wrapper, so the quotation path cannot drift from the
  // grouped one. A Fragment keeps the existing DOM shape (no extra element).
  // #648: a bought quantity belongs to a numbered leaf; an unnumbered row (0)
  // must never inherit a count from a "0" key.
  const boughtFor = useCallback(
    (no: number, subNo = 0): number | undefined =>
      no > 0 ? boughtQuantities?.get(boughtLeafKey(no, subNo)) : undefined,
    [boughtQuantities]
  );
  const togglePanel = useCallback((key: number, defaultOpen: boolean) => {
    setExpanded((prev) => ({
      ...prev,
      [key]: !(prev[key] ?? defaultOpen),
    }));
  }, []);
  const renderRow = (item: EditorItem, index: number, inAggregate = false) => (
    <Fragment key={item.key}>
      {purchaseOrder ? (
        <PoLineRow
          item={item}
          index={index}
          canRemove={allowEmpty || items.length > 1}
          currency={currency}
          uomOptions={uomOptions}
          uomPendingLabel={uomPendingLabel}
          renderItemMeta={renderItemMeta}
          selectionEnabled={selectionEnabled}
          selectionState={lineStateOf(item)}
          subSelection={subViewOf(item)}
          subSelectionEnabled={subSelectionEnabled}
          onSelectRow={selectRow}
          itemTone={itemTone}
          fieldError={fieldError}
          inAggregate={inAggregate}
          boughtQuantityScaled={boughtFor(item.no)}
          boughtFor={boughtFor}
          renderSubItemMeta={renderSubItemMeta}
          allowMergeSubItems={allowMergeSubItems}
          onLineFieldFocus={onLineFieldFocus}
          onLineFieldBlur={onLineFieldBlur}
          onLineSelectCommit={onLineSelectCommit}
          showPanel={
            expanded[item.key] ??
            (item.subItems.length > 0 || item.bullets.length > 0)
          }
          onTogglePanel={togglePanel}
          onRemoveItem={onRemoveItem}
          onChange={onChange}
          onAddBullet={onAddBullet}
          onRemoveBullet={onRemoveBullet}
          onBulletChange={onBulletChange}
          onEnableSubItems={onEnableSubItems}
          onDisableSubItems={onDisableSubItems}
          onAddSubRow={onAddSubRow}
          onRemoveSubRow={onRemoveSubRow}
          onPatchSubRow={onPatchSubRow}
          onMoveSubRow={onMoveSubRow}
          onPasteSubRows={onPasteSubRows}
          onAddSubBullet={onAddSubBullet}
          onRemoveSubBullet={onRemoveSubBullet}
          onSubBulletChange={onSubBulletChange}
          onPasteItems={onPasteItems}
        />
      ) : (
        <ItemRow
          key={item.key}
          item={item}
          index={index}
          canRemove={allowEmpty || items.length > 1}
          currency={currency}
          uomOptions={uomOptions}
          uomPendingLabel={uomPendingLabel}
          fieldError={fieldError}
          boughtQuantityScaled={boughtFor(item.no)}
          boughtFor={boughtFor}
          allowMergeSubItems={allowMergeSubItems}
          tutorialAnchors={tutorialAnchors}
          selectionEnabled={selectionEnabled}
          selectionState={lineStateOf(item)}
          subSelection={subViewOf(item)}
          subSelectionEnabled={subSelectionEnabled}
          onSelectRow={selectRow}
          onLineFieldFocus={onLineFieldFocus}
          onLineFieldBlur={onLineFieldBlur}
          onLineDiscountCommit={onLineDiscountCommit}
          onLineSelectCommit={onLineSelectCommit}
          showPanel={
            expanded[item.key] ??
            (item.subItems.length > 0 || item.bullets.length > 0)
          }
          onTogglePanel={togglePanel}
          onRemoveItem={onRemoveItem}
          onChange={onChange}
          onAddBullet={onAddBullet}
          onRemoveBullet={onRemoveBullet}
          onBulletChange={onBulletChange}
          onEnableSubItems={onEnableSubItems}
          onDisableSubItems={onDisableSubItems}
          onAddSubRow={onAddSubRow}
          onRemoveSubRow={onRemoveSubRow}
          onPatchSubRow={onPatchSubRow}
          onMoveSubRow={onMoveSubRow}
          onPasteSubRows={onPasteSubRows}
          onAddSubBullet={onAddSubBullet}
          onRemoveSubBullet={onRemoveSubBullet}
          onSubBulletChange={onSubBulletChange}
          onPasteItems={onPasteItems}
        />
      )}
      {renderAfterItem?.(item, index)}
    </Fragment>
  );

  // #654: consecutive rows sharing a non-empty aggregate key render inside one
  // wrapper with its header once. Both new props absent (the quotation editor,
  // and every pre-#654 caller) is the original flat map, byte for byte; both
  // present with no key set is the same flat map too, so a grouped-capable PO
  // with no aggregates looks exactly like it always did.
  let lineRows: React.ReactNode;
  // Aggregates are a PO presentation; the quotation editor never groups.
  if (
    !purchaseOrder ||
    aggregateKeyOf === undefined ||
    renderAggregateHeader === undefined
  ) {
    lineRows = items.map((item, index) => renderRow(item, index));
  } else {
    const runs: Array<{ key: string; start: number; items: EditorItem[] }> = [];
    items.forEach((item, index) => {
      const key = aggregateKeyOf(item);
      if (key === "") {
        runs.push({ key: "", start: index, items: [item] });
        return;
      }
      const previous = runs[runs.length - 1];
      if (previous !== undefined && previous.key === key) {
        previous.items.push(item);
        return;
      }
      runs.push({ key, start: index, items: [item] });
    });
    // A flat array, not nested per-run arrays: the row's key must keep its
    // reconciliation identity when a neighbour is removed, or focus is lost
    // and React remounts every row after the removal.
    const rows: React.ReactNode[] = [];
    const runOccurrences = new Map<string, number>();
    for (const run of runs) {
      if (run.key === "") {
        run.items.forEach((item, offset) => {
          rows.push(renderRow(item, run.start + offset));
        });
        continue;
      }
      // Key by the aggregate, not its position: removing an unrelated row
      // above must not remount the aggregate's children and drop focus.
      const occurrence = runOccurrences.get(run.key) ?? 0;
      runOccurrences.set(run.key, occurrence + 1);
      const collapsed = collapsedAggregateKeys?.has(run.key) ?? false;
      rows.push(
        <div
          key={`aggregate:${run.key}:${occurrence}`}
          data-aggregate-key={run.key}
          data-collapsed={collapsed ? "true" : undefined}
          role="group"
          aria-labelledby={`po-aggregate-title-${run.key}`}
          className="relative bg-accent-50/40"
        >
          {/* The header's own inputs must never feed the line grid's arrow /
              Enter handler: typing a title or quantity is not moving a cell. */}
          <div
            data-aggregate-header
            onKeyDown={(event) => event.stopPropagation()}
          >
            {renderAggregateHeader(run.key, run.items)}
          </div>
          {collapsed ? (
            <button
              type="button"
              data-aggregate-hidden-summary=""
              onClick={() => onToggleAggregate?.(run.key)}
              className={`block w-full px-4 pb-2.5 text-left text-caption text-ink-500 transition-colors duration-150 hover:text-ink-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/40 ${PO_LINE_DESCRIPTION_INSET}`}
            >
              <span className="tnum tabular-nums">{run.items.length}</span> item
              {run.items.length === 1 ? "" : "s"} hidden
            </button>
          ) : (
            <div data-aggregate-children="" className="relative">
              {/* The tree guide drops from the header's chevron through the
                  lead gutter, so the children keep every column edge. */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-4 left-[27px] top-0 z-10 hidden w-px bg-accent-300 @3xl:block"
              />
              <div className="divide-y divide-rule/70">
                {run.items.map((item, offset) =>
                  renderRow(item, run.start + offset, true)
                )}
              </div>
            </div>
          )}
        </div>
      );
    }
    lineRows = rows;
  }

  if (purchaseOrder) {
    return (
      <div
        data-po-line-editor=""
        className="@container rounded-xl border border-rule bg-white shadow-card"
      >
        {items.length > 0 ? (
          <div
            aria-hidden="true"
            data-po-line-header=""
            className={`hidden rounded-t-[11px] border-b border-rule bg-paper-subtle/60 px-4 py-2 text-caption font-medium text-ink-500 ${PO_LINE_GRID}`}
          >
            <span className="@3xl:col-start-1 @3xl:row-start-1 @3xl:text-right">#</span>
            <span className="@3xl:col-start-3 @3xl:row-start-1 @3xl:pl-2.5">UoM</span>
            <span className="@3xl:col-start-4 @3xl:row-start-1 @3xl:pr-2.5 @3xl:text-right">
              Qty
            </span>
            <span className="@3xl:col-start-5 @3xl:row-start-1 @3xl:pr-2.5 @3xl:text-right">
              Unit price
            </span>
            <span className="@3xl:col-start-6 @3xl:row-start-1 @3xl:text-right">
              Total
            </span>
          </div>
        ) : (
          <p
            data-po-lines-empty=""
            className={`rounded-t-[11px] px-4 py-8 text-center text-small text-ink-500 @3xl:text-left ${PO_LINE_DESCRIPTION_INSET}`}
          >
            No lines yet. Add the customer's first line.
          </p>
        )}
        <div
          ref={gridRef}
          onKeyDown={gridKeyDown}
          className={`divide-y divide-rule${selectionActive || treeSelectionActive ? " has-selection" : ""}`}
        >
          {lineRows}
        </div>

        <div
          className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-b-[11px] border-t border-rule bg-paper-subtle/60 px-4 py-1.5 ${PO_LINE_GRID}`}
        >
          <div className="@3xl:col-start-2 @3xl:-ml-0.5">
            <Button
              variant="ghost"
              size="sm"
              aria-label="Add extra line"
              data-tutorial="po-add-line"
              onClick={onAddItem}
              leading={
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M8 3.333v9.334M3.333 8h9.334" />
                </svg>
              }
            >
              Add extra line
            </Button>
          </div>
          {items.length > 0 ? (
            <p className="text-caption text-ink-500 @3xl:col-start-3 @3xl:col-end-7 @3xl:text-right @3xl:leading-9">
              <span className="tnum">{filledLines}</span> of{" "}
              <span className="tnum">{items.length}</span> filled
              {discountedLines > 0 ? (
                <>
                  {" · "}
                  <span className="tnum">{discountedLines}</span> with a legacy
                  row discount
                </>
              ) : null}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      data-quote-line-editor=""
      className="@container rounded-xl border border-rule bg-white shadow-card"
    >
      {/* #735: one column header for every line and sub-item; tier 1 of each
          row is its full-width description, so it needs no label here. */}
      <div
        aria-hidden="true"
        data-quote-line-header=""
        className={`hidden rounded-t-[11px] border-b border-rule bg-paper-subtle/60 px-4 py-2 text-caption font-medium text-ink-500 ${QUOTE_LINE_GRID}`}
      >
        <span className="@3xl:text-right">#</span>
        <span className="@3xl:pl-2.5">UoM</span>
        <span className="@3xl:pr-2.5 @3xl:text-right">Qty</span>
        <span className="@3xl:pr-2.5 @3xl:text-right">Unit cost</span>
        <span>Margin</span>
        <span>Discount</span>
        <span className="@3xl:text-right">Profit</span>
        <span className="@3xl:text-right">Sells for</span>
      </div>
      <div
        ref={gridRef}
        onKeyDown={gridKeyDown}
        className="divide-y divide-rule"
      >
        {lineRows}
      </div>

      <div
        className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-b-[11px] border-t border-rule bg-paper-subtle/60 px-4 py-1.5 ${QUOTE_LINE_GRID}`}
      >
        <div className="@3xl:col-start-2 @3xl:col-end-5 @3xl:-ml-0.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={onAddItem}
            leading={
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M8 3.333v9.334M3.333 8h9.334" />
              </svg>
            }
          >
            Add line
          </Button>
        </div>
        <p className="text-caption text-ink-500 @3xl:col-start-5 @3xl:col-end-9 @3xl:text-right @3xl:leading-9">
          <span className="tnum">{filledLines}</span> of{" "}
          <span className="tnum">{items.length}</span> filled
          {marginedLines > 0 ? (
            <>
              {" · "}
              <span className="tnum">{marginedLines}</span> with margin
            </>
          ) : null}
          {itemizedLines > 0 ? (
            <>
              {" · "}
              <span className="tnum">{itemizedLines}</span> with sub-items
            </>
          ) : null}
        </p>
      </div>
    </div>
  );
}

/**
 * A bullet input whose text wraps instead of scrolling away. It looks like a
 * textarea and grows with its content, but the stored value stays a single
 * line: pasted newlines become spaces and Enter blurs instead of inserting
 * one, so bullets keep the shape the paste parsers and the customer copy
 * expect.
 */
function WrappingLine({
  value,
  onChange,
  ariaLabel,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder: string;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={value}
      onChange={(event) =>
        onChange(event.target.value.replace(/\r?\n/g, " "))
      }
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      className="block min-w-0 flex-1 resize-none overflow-hidden rounded-md px-1.5 py-1 text-caption leading-[16px] text-ink-700 outline-hidden transition-colors duration-150 placeholder:text-ink-400 hover:bg-paper-subtle focus:bg-white focus:ring-2 focus:ring-accent-500/20"
    />
  );
}

/** Line-grid control (PO and quotation): one fixed height shared by every
 *  field, sub-item and menu. */
const gridCellClass =
  "h-9 w-full rounded-md border border-rule bg-white px-2.5 text-body text-ink-900 outline-hidden transition duration-150 ease-out-quart placeholder:text-ink-400 hover:border-ink-300 focus:border-accent-400 focus:ring-2 focus:ring-accent-500/20 disabled:bg-paper-subtle disabled:text-ink-500";

/** #739: the description cell. The same box, but a wrapping textarea: at
 *  least today's 36px (21px line + 6.5px padding top and bottom + border),
 *  growing a line at a time with the text. */
const descriptionCellClass = gridCellClass.replace("h-9 ", "min-h-9 py-[6.5px] ");

/** The same input shape with the invalid-state border and focus ring. */
function invalidCellClass(base: string): string {
  return base
    .replace("border-rule", "border-danger-400")
    .replace("hover:border-ink-300", "hover:border-danger-400")
    .replace("focus:border-accent-400", "focus:border-danger-400")
    .replace("focus:ring-accent-500/20", "focus:ring-danger-400/30");
}

function invalidFieldAttrs(error: string | null, invalidField?: string) {
  if (error === null || invalidField === undefined) return {};
  return {
    "aria-invalid": "true" as const,
    "aria-describedby": `${invalidField}-error`,
    "data-invalid-field": invalidField,
  };
}

// The xmlns attribute is load-bearing, not decoration: a data-URI SVG used as
// a background image is parsed in image mode, which has no HTML parser to
// imply the SVG namespace — without the attribute Chrome paints nothing at
// all, silently (verified in the ui-snapshot container: the same SVG with
// and without it). This was the one copy of the idiom that lacked it (#430).
const uomChevronStyle = {
  backgroundImage:
    "url(\"data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23767469' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
} as const;

/**
 * A UoM select that cannot lie: a controlled select renders an unknown value
 * as its first option, so when the stored unit is not a known one it is added
 * as an option of its own — visibly not one of the offered choices, one click
 * from being put right.
 */
function UoMSelect({
  value,
  options,
  onChange,
  ariaLabel,
  onFocus,
  onBlur,
  disabled,
  dataAttrs,
  pendingLabel,
  error = null,
  invalidField,
}: {
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  ariaLabel: string;
  onFocus?: () => void;
  onBlur?: () => void;
  disabled?: boolean;
  dataAttrs?: Record<string, string | number>;
  /** Shown, disabled, while the served list is still empty so the control
   *  never renders a stale or invented list. Empty options is never "no
   *  units": a company always has at least one, so an empty list means the
   *  read hasn't landed (or failed) yet. */
  pendingLabel?: string;
  error?: string | null;
  invalidField?: string;
}) {
  // An empty options list is the loading/unavailable window, not a real empty
  // catalog. The control is disabled and shows the pending label rather than
  // the "(not recognised)" fallback, which would look like a stored fault.
  const loading = options.length === 0;
  const known = options.some((option) => option.value === value);
  const baseClass = gridCellClass;
  const selectClass = `${error === null ? baseClass : invalidCellClass(baseClass)} appearance-none bg-[length:10px] bg-[right_0.6rem_center] bg-no-repeat pr-7`;
  return (
    <select
      {...dataAttrs}
      {...invalidFieldAttrs(error, invalidField)}
      aria-label={ariaLabel}
      value={loading ? "" : value}
      disabled={disabled || loading}
      onFocus={onFocus}
      onBlur={onBlur}
      onChange={(event) => onChange(event.target.value)}
      className={selectClass}
      style={uomChevronStyle}
    >
      {loading ? (
        <option value="">{pendingLabel ?? "Loading units…"}</option>
      ) : (
        <>
          {known ? null : <option value={value}>{`${value} (not recognised)`}</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </>
      )}
    </select>
  );
}

/**
 * #747: the line menu's actions, one list for both editors so the labels,
 * their order and their position cannot drift apart. Delete is appended by
 * the caller (it carries the row's own name and bought warning).
 */
function lineMenuItems({
  hasSubItems,
  allowMerge,
  onAddSubItem,
  onAddDescriptionLine,
  onSplit,
  onMerge,
}: {
  hasSubItems: boolean;
  allowMerge: boolean;
  onAddSubItem: () => void;
  onAddDescriptionLine: () => void;
  onSplit: () => void;
  onMerge: () => void;
}): RowMenuItem[] {
  if (hasSubItems) {
    const out: RowMenuItem[] = [
      { id: "add-sub-item", label: "Add sub-item", onSelect: onAddSubItem },
    ];
    if (allowMerge) {
      out.push({
        id: "merge",
        label: "Convert back to a plain line",
        title:
          "The sub-item descriptions return as description lines; quantities, costs and margins are discarded.",
        onSelect: onMerge,
      });
    }
    return out;
  }
  return [
    {
      id: "add-description-line",
      label: "Add description line",
      onSelect: onAddDescriptionLine,
    },
    {
      id: "split",
      label: "Split into sub-items",
      title:
        "Each sub-item is priced on its own; the line becomes their sum and always quantity 1.",
      onSelect: onSplit,
    },
  ];
}

interface RowMenuItem {
  id: string;
  label: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  tone?: "danger";
  onSelect: () => void;
}

/** The menu's width (w-52) and the gap to its trigger, in px. */
const ROW_MENU_WIDTH = 208;
const ROW_MENU_GAP = 4;
const ROW_MENU_EDGE = 8;

/**
 * Where the open menu sits: under its trigger, right edges aligned, or above
 * it when the viewport has no room below. Pure, so the flip is testable.
 */
export function rowMenuPlacement(
  trigger: { top: number; bottom: number; right: number },
  menuHeight: number,
  viewport: { width: number; height: number }
): { top: number; left: number; placement: "top" | "bottom" } {
  const left = Math.max(
    ROW_MENU_EDGE,
    Math.min(trigger.right - ROW_MENU_WIDTH, viewport.width - ROW_MENU_WIDTH - ROW_MENU_EDGE)
  );
  const below = trigger.bottom + ROW_MENU_GAP;
  const fitsBelow = below + menuHeight <= viewport.height - ROW_MENU_EDGE;
  const above = trigger.top - ROW_MENU_GAP - menuHeight;
  if (!fitsBelow && above >= ROW_MENU_EDGE) {
    return { top: above, left, placement: "top" };
  }
  return { top: below, left, placement: "bottom" };
}

/**
 * The line / sub-item row menu (⋯), shared by the PO and quotation grids.
 * #747: it renders in a portal on document.body, so no later row can paint
 * over it, anchored to its trigger and flipped upward when there is no room
 * below. Keyboard: Enter/Space or the arrows open it, the arrows move, Esc
 * closes and returns focus to the trigger; an outside click, a scroll or a
 * resize closes it too. A divider sets the danger action (Delete) apart.
 */
function RowMenu({
  label,
  items,
  tutorialAnchor,
}: {
  label: string;
  items: RowMenuItem[];
  /** #735: the quotation tour points at the menu that now holds Split. */
  tutorialAnchor?: string;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    placement: "top" | "bottom";
  } | null>(null);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const closeMenu = useCallback((refocusTrigger: boolean) => {
    setOpen(false);
    setPosition(null);
    if (refocusTrigger) triggerRef.current?.focus();
  }, []);

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (trigger === null || menu === null) return;
    setPosition(
      rowMenuPlacement(trigger.getBoundingClientRect(), menu.offsetHeight, {
        width: window.innerWidth,
        height: window.innerHeight,
      })
    );
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  // Focus the first item only once the menu is placed: until then it is
  // visibility:hidden, and a browser refuses focus inside a hidden subtree.
  const placed = position !== null;
  useEffect(() => {
    if (!open || !placed) return;
    const first = items.findIndex((item) => !item.disabled);
    if (first >= 0) itemRefs.current[first]?.focus({ preventScroll: true });
    // Focus moves once, when the menu becomes visible.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, placed]);

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      ((rootRef.current?.contains(target) ?? false) ||
        (menuRef.current?.contains(target) ?? false));
    const onPointerDown = (event: MouseEvent) => {
      if (!inside(event.target)) closeMenu(false);
    };
    // Anything that moves the trigger would leave the menu floating in the
    // wrong place, so it closes; focus goes back to the ⋯ button when it was
    // inside the menu.
    const onMove = (event: Event) => {
      if (event.type === "scroll" && inside(event.target)) return;
      const focusInside = inside(document.activeElement);
      closeMenu(focusInside);
    };
    // Esc closes the menu wherever focus is (it can still be on ⋯ after a
    // touch or a click that the browser did not let move focus).
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeMenu(true);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
    // Item identity is rebuilt every render; the listeners only need `open`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const enabledIndexes = (): number[] => {
    const out: number[] = [];
    items.forEach((item, index) => {
      if (!item.disabled) out.push(index);
    });
    return out;
  };

  const focusEdge = (edge: "first" | "last") => {
    const enabled = enabledIndexes();
    if (enabled.length === 0) return;
    const target = edge === "first" ? enabled[0] : enabled[enabled.length - 1];
    itemRefs.current[target]?.focus();
  };

  const moveFocus = (direction: 1 | -1) => {
    const enabled = enabledIndexes();
    if (enabled.length === 0) return;
    const active = enabled.findIndex(
      (index) => itemRefs.current[index] === document.activeElement
    );
    const next =
      active < 0
        ? direction > 0
          ? 0
          : enabled.length - 1
        : (active + direction + enabled.length) % enabled.length;
    itemRefs.current[enabled[next]]?.focus();
  };

  const choose = (item: RowMenuItem) => {
    if (item.disabled) return;
    const trigger = triggerRef.current;
    setOpen(false);
    setPosition(null);
    item.onSelect();
    const active = document.activeElement;
    const focusLeftMenu =
      active !== null &&
      active !== document.body &&
      !(rootRef.current?.contains(active) ?? false) &&
      !(menuRef.current?.contains(active) ?? false);
    // Keep focus on the trigger for in-place actions; when the action moved
    // focus somewhere else (the next line, a new detail input), leave it there.
    if (trigger !== null && trigger.isConnected && !focusLeftMenu) {
      trigger.focus();
    }
  };

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveFocus(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveFocus(-1);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      focusEdge("first");
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      focusEdge("last");
    }
  };

  const firstDanger = items.findIndex((item) => item.tone === "danger");
  const menu =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={`Actions for ${label}`}
            data-row-menu=""
            data-placement={position?.placement ?? "bottom"}
            onKeyDown={onMenuKeyDown}
            style={{
              top: position?.top ?? 0,
              left: position?.left ?? 0,
              visibility: position === null ? "hidden" : undefined,
            }}
            className="fixed z-50 w-52 rounded-lg border border-rule bg-white py-1 shadow-pop"
          >
            {items.map((item, index) => (
              <Fragment key={item.id}>
                {index === firstDanger && index > 0 ? (
                  <div role="separator" className="my-1 h-px bg-rule" />
                ) : null}
                <button
                  ref={(node) => {
                    itemRefs.current[index] = node;
                  }}
                  type="button"
                  role="menuitem"
                  aria-label={item.ariaLabel}
                  title={item.title}
                  disabled={item.disabled}
                  onClick={() => choose(item)}
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left text-small outline-hidden transition-colors duration-100 focus-visible:outline-hidden ${
                    item.disabled
                      ? "text-ink-300"
                      : item.tone === "danger"
                        ? "text-danger-700 hover:bg-danger-50 focus-visible:bg-danger-50"
                        : "text-ink-700 hover:bg-paper-subtle focus-visible:bg-accent-50 focus-visible:text-accent-800"
                  }`}
                >
                  {item.label}
                </button>
              </Fragment>
            ))}
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={rootRef}
      data-tutorial={tutorialAnchor}
      className="relative flex justify-end"
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={`More actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? closeMenu(false) : setOpen(true))}
        onKeyDown={onTriggerKeyDown}
        className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors duration-150 hover:bg-paper-muted hover:text-ink-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
          open ? "bg-paper-muted text-ink-700" : "text-ink-400"
        }`}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="3" cy="8" r="1.4" />
          <circle cx="8" cy="8" r="1.4" />
          <circle cx="13" cy="8" r="1.4" />
        </svg>
      </button>
      {menu}
    </div>
  );
}

/** One captioned line-grid field; below @3xl the caption is visible, at grid
 *  widths it is visually hidden under the shared column header. */
function GridField({
  label,
  className,
  children,
  captionEnd = false,
}: {
  label: string;
  className: string;
  children: React.ReactNode;
  /** Stacked card: a right-aligned figure gets a right-aligned caption. */
  captionEnd?: boolean;
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      <span
        className={`mb-1 block text-caption font-medium text-ink-500 @3xl:sr-only${
          captionEnd ? " text-right" : ""
        }`}
      >
        {label}
      </span>
      {children}
    </div>
  );
}

/** A money figure that sits on the same 36px line as the inputs beside it. */
function GridAmount({
  value,
  emphasis,
  title,
  startWhenStacked = false,
}: {
  value: string;
  /** line/sub: a sell total; muted/loss: the quotation's signed profit. */
  emphasis: "line" | "sub" | "muted" | "loss";
  title?: string;
  /** Stacked card: sit under its caption instead of at the cell's end. */
  startWhenStacked?: boolean;
}) {
  const tone =
    emphasis === "line"
      ? "font-semibold text-ink-900"
      : emphasis === "sub"
        ? "text-ink-700"
        : emphasis === "loss"
          ? "font-medium text-danger-600"
          : "text-ink-500";
  return (
    <div
      title={title}
      className={`tnum flex h-9 items-center whitespace-nowrap text-body tabular-nums ${
        startWhenStacked ? "justify-start @3xl:justify-end" : "justify-end"
      } ${tone}`}
    >
      {value}
    </div>
  );
}

/**
 * The row's validation messages, one strip under the inputs. Messages live
 * here instead of inside each narrow column so a long sentence never wraps a
 * Qty cell into four lines or pushes one input below its neighbours; the red
 * border marks the field, and aria-describedby ties each message to it.
 */
function RowErrors({
  errors,
  className = "",
  span = PO_LINE_META_SPAN,
}: {
  errors: Array<{ invalidField: string; message: string }>;
  className?: string;
  /** The grid columns the strip spans (the PO or the quotation template). */
  span?: string;
}) {
  if (errors.length === 0) return null;
  return (
    <div
      data-po-row-errors=""
      className={`flex flex-wrap gap-x-4 gap-y-0.5 ${span} ${className}`}
    >
      {errors.map((error) => (
        <p
          key={error.invalidField}
          id={`${error.invalidField}-error`}
          className="text-caption text-danger-600"
        >
          {error.message}
        </p>
      ))}
    </div>
  );
}

function DetailLinesToggle({
  count,
  expanded,
  onToggle,
  noun = " description line",
}: {
  count: number;
  expanded: boolean;
  onToggle: () => void;
  /**
   * #747: what the lines are called, singular: a line's own "description
   * line"s, a sub-item's "sub-sub-item"s -- the menu's words, in both editors.
   */
  noun?: string;
}) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-caption text-ink-500 outline-hidden transition-colors duration-150 hover:bg-paper-muted hover:text-ink-800 focus-visible:ring-2 focus-visible:ring-accent-500/40"
    >
      <svg
        width="10"
        height="10"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        aria-hidden="true"
        className={`transition-transform duration-150 ease-out-quart ${
          expanded ? "rotate-90" : ""
        }`}
      >
        <path d="M6 3.5l4 4.5-4 4.5" />
      </svg>
      <span className="tnum tabular-nums">{count}</span>
      {noun}
      {count === 1 ? "" : "s"}
    </button>
  );
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * Detail lines (PO detail lines, quotation description lines and
 * sub-sub-items): a quiet bulleted list in the description column. Each line
 * is a borderless wrapping field; its remove button appears on hover or focus
 * so a list of ten details is not a column of ten ×s.
 */
function DetailLines({
  lines,
  placeholder,
  ariaLabel,
  onRemove,
  onChange,
  onAdd,
  addLabel,
  focusTick,
  layout,
  selectLine,
}: {
  lines: string[];
  placeholder: string;
  ariaLabel: (position: number) => string;
  onRemove: (index: number) => void;
  onChange: (index: number, value: string) => void;
  /** Plain lines add from here; sub-items add through their row menu. */
  onAdd?: () => void;
  addLabel?: string;
  /** Bumped by the sub-item menu to focus the newly added detail line. */
  focusTick?: number;
  /**
   * #747: sub-sub-items render as rows of their own on the line grid (the
   * container spans the whole row, each line is a grid row whose text sits in
   * the description span), so each can carry a lead-column checkbox.
   */
  layout?: { container: string; grid: string; span: string };
  selectLine?: (index: number) => SubSubSelection | undefined;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (focusTick === undefined || focusTick <= 0) return;
    const fields = listRef.current?.querySelectorAll("textarea");
    fields?.[fields.length - 1]?.focus();
  }, [focusTick, lines.length]);
  if (lines.length === 0 && onAdd === undefined) return null;
  if (layout !== undefined) {
    return (
      <div
        ref={listRef}
        data-po-detail-lines=""
        className={`flex flex-col ${layout.container}`}
      >
        {lines.map((line, lineIndex) => {
          const selection = selectLine?.(lineIndex);
          const selected = selection?.state === "checked";
          return (
            <div
              key={lineIndex}
              data-sub-sub-row=""
              data-row-select={selection === undefined ? undefined : ""}
              data-selected={selected ? "true" : undefined}
              onClick={selection?.onRowClick}
              onMouseDown={selection?.onRowMouseDown}
              className={`group/detail relative flex items-start gap-2 rounded-md transition-colors duration-150 ${layout.grid}${
                selection === undefined ? "" : " group/row"
              }${selected ? " bg-accent-50" : ""}`}
            >
              {selection === undefined ? null : (
                <LeadCell number="" height="h-6" selection={selection} />
              )}
              <div className={`flex min-w-0 flex-1 items-start gap-1.5 ${layout.span}`}>
                <span
                  aria-hidden="true"
                  className="ml-1 mt-[10px] size-1 shrink-0 rounded-full bg-ink-300"
                />
                <WrappingLine
                  ariaLabel={ariaLabel(lineIndex + 1)}
                  placeholder={placeholder}
                  value={line}
                  onChange={(value) => onChange(lineIndex, value)}
                />
                <button
                  type="button"
                  aria-label={`Delete ${lowerFirst(ariaLabel(lineIndex + 1))}`}
                  onClick={() => onRemove(lineIndex)}
                  className="flex size-6 shrink-0 items-center justify-center rounded-md text-ink-400 opacity-0 transition duration-150 hover:bg-danger-50 hover:text-danger-600 focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-danger-400/40 group-hover/detail:opacity-100 group-focus-within/detail:opacity-100 [@media(pointer:coarse)]:opacity-100"
                >
                  <svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M4 4l8 8M12 4l-8 8" />
                  </svg>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <div ref={listRef} data-po-detail-lines="" className="flex flex-col">
      {lines.map((line, lineIndex) => (
        <div
          key={lineIndex}
          className="group/detail flex items-start gap-1.5"
        >
          <span
            aria-hidden="true"
            className="ml-1 mt-[10px] size-1 shrink-0 rounded-full bg-ink-300"
          />
          <WrappingLine
            ariaLabel={ariaLabel(lineIndex + 1)}
            placeholder={placeholder}
            value={line}
            onChange={(value) => onChange(lineIndex, value)}
          />
          <button
            type="button"
            aria-label={`Delete ${lowerFirst(ariaLabel(lineIndex + 1))}`}
            onClick={() => onRemove(lineIndex)}
            className="flex size-6 shrink-0 items-center justify-center rounded-md text-ink-400 opacity-0 transition duration-150 hover:bg-danger-50 hover:text-danger-600 focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-danger-400/40 group-hover/detail:opacity-100 group-focus-within/detail:opacity-100 [@media(pointer:coarse)]:opacity-100"
          >
            <svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
      ))}
      {onAdd === undefined ? null : (
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex h-7 w-fit items-center gap-1.5 rounded-md px-1.5 text-caption text-ink-500 transition-colors duration-150 hover:bg-paper-muted hover:text-ink-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
        >
          <svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
            <path d="M8 3.333v9.334M3.333 8h9.334" />
          </svg>
          {addLabel}
        </button>
      )}
    </div>
  );
}

const SELECT_CLICK_SKIP = 'input, select, textarea, button, a, [role="menu"]';
const SELECT_PRESS_SKIP = 'select, textarea, button, a, [role="menu"]';

type SelectGestureEvent = {
  shiftKey: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
};

function hasSelectModifier(event: SelectGestureEvent): boolean {
  return event.shiftKey || Boolean(event.metaKey) || Boolean(event.ctrlKey);
}

function checkboxGesture(event: SelectGestureEvent): {
  shift: boolean;
  toggle: boolean;
} {
  if (event.shiftKey) {
    return { shift: true, toggle: Boolean(event.metaKey || event.ctrlKey) };
  }
  return { shift: false, toggle: true };
}

/**
 * #740: the pointer and keyboard handlers one selectable line row shares, for
 * the PO grid and the quotation grid alike.
 *
 * - click on the row body selects (Shift extends, Cmd/Ctrl toggles); a plain
 *   click is ignored while text is highlighted so dragging to copy still
 *   works, but a modifier click always selects.
 * - mousedown with a modifier on the row body is cancelled, so the browser
 *   does not extend a text highlight under the selection gesture. Typing
 *   fields, menus and buttons keep their own press behaviour.
 */
function rowSelectionHandlers(
  enabled: boolean,
  select: ((gesture: { shift: boolean; toggle: boolean }) => void) | undefined
) {
  // #747: rows nest (a PO sub-item sits inside its line's row, a sub-sub-item
  // inside its sub-item's), so a row only answers gestures that landed on
  // itself, never ones a nested selectable row owns.
  const ownsEvent = (event: React.MouseEvent<HTMLElement>): boolean => {
    const target = event.target as HTMLElement | null;
    return target?.closest?.("[data-row-select]") === event.currentTarget;
  };
  return {
    onClick(event: React.MouseEvent<HTMLElement>) {
      if (!enabled || select === undefined) return;
      if (!ownsEvent(event)) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.(SELECT_CLICK_SKIP)) return;
      if (!hasSelectModifier(event)) {
        const highlighted =
          typeof window !== "undefined" &&
          typeof window.getSelection === "function"
            ? window.getSelection()
            : null;
        if (
          highlighted !== null &&
          typeof highlighted.toString === "function" &&
          highlighted.toString() !== ""
        ) {
          return;
        }
      }
      select({
        shift: event.shiftKey,
        toggle: event.metaKey || event.ctrlKey,
      });
    },
    onMouseDown(event: React.MouseEvent<HTMLElement>) {
      if (!enabled || !hasSelectModifier(event)) return;
      if (!ownsEvent(event)) return;
      const target = event.target as HTMLElement | null;
      if (isEditableTarget(target)) return;
      if (target?.closest?.(SELECT_PRESS_SKIP)) return;
      event.preventDefault();
    },
    onCheckboxClick(event: React.MouseEvent<HTMLInputElement>) {
      event.stopPropagation();
      select?.(checkboxGesture(event));
    },
    onCheckboxKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
      if (event.key !== " " && event.key !== "Spacebar") return;
      event.preventDefault();
      select?.(checkboxGesture(event));
    },
  };
}

/**
 * The lead cell: the row number, with the selection checkbox in the same
 * place. The checkbox shows on row hover, on keyboard focus and when the row
 * is selected; otherwise the number reads alone, so 60 rows do not carry 60
 * empty boxes and the description column starts one column earlier.
 */
type SubSelectionView = ReadonlyMap<
  number,
  { state?: RowSelectionState; bullets: Array<RowSelectionState | undefined> }
>;

interface LeadSelection {
  label: string;
  state: RowSelectionState | undefined;
  onClick: (event: React.MouseEvent<HTMLInputElement>) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
}

/** A sub-sub-item row's checkbox plus its row-body gestures. */
interface SubSubSelection extends LeadSelection {
  onRowClick: (event: React.MouseEvent<HTMLElement>) => void;
  onRowMouseDown: (event: React.MouseEvent<HTMLElement>) => void;
}

/** What a sub-item row needs to be selectable: its states and the selector. */
interface SubRowSelection {
  state?: RowSelectionState;
  bullets: Array<RowSelectionState | undefined>;
  select: (rowKey: string, gesture: { shift: boolean; toggle: boolean }) => void;
}

/** The checkbox and row gestures for one selectable row. */
function rowSelection(
  rowKey: string,
  label: string,
  state: RowSelectionState | undefined,
  select: SubRowSelection["select"]
): SubSubSelection {
  const handlers = rowSelectionHandlers(true, (gesture) => select(rowKey, gesture));
  return {
    label,
    state,
    onClick: handlers.onCheckboxClick,
    onKeyDown: handlers.onCheckboxKeyDown,
    onRowClick: handlers.onClick,
    onRowMouseDown: handlers.onMouseDown,
  };
}

/** #747: the selection checkbox, with the mixed (indeterminate) state. */
function SelectionCheckbox({
  selection,
  className,
}: {
  selection: LeadSelection;
  className: string;
}) {
  const ref = useRef<HTMLInputElement | null>(null);
  const mixed = selection.state === "mixed";
  useEffect(() => {
    if (ref.current !== null) ref.current.indeterminate = mixed;
  }, [mixed]);
  const shown = selection.state !== undefined;
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={selection.label}
      aria-checked={mixed ? "mixed" : undefined}
      data-selection-state={selection.state}
      checked={selection.state === "checked"}
      onChange={() => undefined}
      onClick={selection.onClick}
      onKeyDown={selection.onKeyDown}
      className={`peer absolute top-1/2 size-4 -translate-y-1/2 rounded border-rule-strong accent-accent-700 transition-opacity duration-150 ${className} ${
        shown
          ? "opacity-100"
          : "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 [@media(pointer:coarse)]:opacity-100"
      }`}
    />
  );
}

function LeadCell({
  number,
  selection,
  height = "h-9",
}: {
  number: string;
  selection?: LeadSelection;
  /** A sub-sub-item row is one caption line tall. */
  height?: string;
}) {
  const shown = selection?.state !== undefined;
  return (
    <div
      data-selection-rail={selection === undefined ? undefined : ""}
      className={`relative flex ${height} min-w-6 shrink-0 items-center @3xl:col-start-1 @3xl:row-start-1 @3xl:justify-end`}
    >
      {selection === undefined ? null : (
        <SelectionCheckbox
          selection={selection}
          className="left-0 @3xl:left-auto @3xl:right-0"
        />
      )}
      {number === "" ? null : (
        <span
          aria-hidden="true"
          data-po-row-number=""
          className={`tnum whitespace-nowrap text-caption tabular-nums text-ink-400${
            selection === undefined
              ? ""
              : shown
                ? " invisible"
                : " group-hover/row:invisible peer-focus-visible:invisible [@media(pointer:coarse)]:invisible"
          }`}
        >
          {number}
        </span>
      )}
    </div>
  );
}

/**
 * #722: one purchase-order line row in the shared aligned grid. Quotation
 * mode keeps the original ItemRow untouched; this grid is PO-only.
 */
const PoLineRow = memo(function PoLineRow({
  item,
  index,
  canRemove,
  currency,
  uomOptions,
  uomPendingLabel,
  renderItemMeta,
  renderSubItemMeta,
  boughtQuantityScaled,
  boughtFor,
  selectionEnabled = false,
  selectionState,
  subSelection,
  subSelectionEnabled = false,
  onSelectRow,
  itemTone,
  fieldError,
  inAggregate = false,
  allowMergeSubItems,
  onLineFieldFocus,
  onLineFieldBlur,
  onLineSelectCommit,
  showPanel,
  onTogglePanel,
  onRemoveItem,
  onChange,
  onAddBullet,
  onRemoveBullet,
  onBulletChange,
  onEnableSubItems,
  onDisableSubItems,
  onAddSubRow,
  onRemoveSubRow,
  onPatchSubRow,
  onMoveSubRow,
  onPasteSubRows,
  onAddSubBullet,
  onRemoveSubBullet,
  onSubBulletChange,
  onPasteItems,
}: {
  item: EditorItem;
  index: number;
  canRemove: boolean;
  currency: CurrencyInfo;
  uomOptions: readonly { value: string; label: string }[];
  uomPendingLabel?: string;
  renderItemMeta?: (item: EditorItem, index: number) => React.ReactNode;
  renderSubItemMeta?: (
    item: EditorItem,
    sub: EditorSubItem,
    index: number,
    subIndex: number
  ) => React.ReactNode;
  boughtQuantityScaled?: number;
  boughtFor?: (no: number, subNo?: number) => number | undefined;
  selectionEnabled?: boolean;
  /** #747: this line's own selection state. */
  selectionState?: RowSelectionState;
  /** #747: the sub-items' and sub-sub-items' states (cached per line). */
  subSelection?: SubSelectionView;
  subSelectionEnabled?: boolean;
  onSelectRow?: (
    rowKey: string,
    index: number,
    gesture: { shift: boolean; toggle: boolean }
  ) => void;
  itemTone?: (item: EditorItem) => ItemTone | undefined;
  fieldError?: ItemFieldError;
  inAggregate?: boolean;
  allowMergeSubItems: boolean;
  onLineFieldFocus?: (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => void;
  onLineFieldBlur?: (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => void;
  onLineSelectCommit?: (
    itemKey: number,
    field: EditorLineField,
    value: string,
    subId?: number
  ) => void;
  showPanel: boolean;
  onTogglePanel: (key: number, defaultOpen: boolean) => void;
  onRemoveItem: (key: number) => void;
  onChange: (
    key: number,
    field: keyof EditorItem,
    value: string | string[] | boolean
  ) => void;
  onAddBullet: (key: number) => void;
  onRemoveBullet: (key: number, bulletIndex: number) => void;
  onBulletChange: (key: number, bulletIndex: number, value: string) => void;
  onEnableSubItems: (key: number) => void;
  onDisableSubItems: (key: number) => void;
  onAddSubRow: (key: number) => void;
  onRemoveSubRow: (key: number, subId: number) => void;
  onPatchSubRow: (
    key: number,
    subId: number,
    patch: Partial<EditorSubItem>
  ) => void;
  onMoveSubRow: (key: number, subId: number, direction: -1 | 1) => void;
  /** Optional: purchase orders have no paste, so they omit it and no paste field renders. */
  onPasteSubRows?: (
    key: number,
    event: React.ClipboardEvent<HTMLTextAreaElement>
  ) => void;
  onAddSubBullet: (key: number, subId: number) => void;
  onRemoveSubBullet: (
    key: number,
    subId: number,
    bulletIndex: number
  ) => void;
  onSubBulletChange: (
    key: number,
    subId: number,
    bulletIndex: number,
    value: string
  ) => void;
  onPasteItems?: (key: number, event: React.ClipboardEvent<HTMLElement>) => void;
}) {
  const [subListFocused, setSubListFocused] = useState(false);
  const hasSubItems = item.subItems.length > 0;
  const rollup = hasSubItems ? subItemsRollup(item.subItems) : null;
  const unitCost = parseIntOrZero(item.unitPrice);
  const marginPercent = parseIntOrZero(item.marginPercent);
  const listUnit = applyMargin(unitCost, marginPercent, item.marginEnabled);
  const discountPercent = parseIntOrZero(item.discountPercent);
  const sellUnit = applyDiscount(listUnit, discountPercent, item.discountEnabled);
  const sellTotal = quantityTimes(sellUnit, item.qty);
  const totalMinor = rollup !== null ? rollup.sell : sellTotal;
  const resolvedMeta =
    renderItemMeta !== undefined ? renderItemMeta(item, index) : undefined;
  const tone = itemTone?.(item);
  const lineError = (field: ItemField): string | null =>
    fieldError?.(item, null, field) ?? null;
  const lineInvalidField = (field: ItemField): string =>
    `line-${item.key}-${field}`;
  const descriptionError = lineError("description");
  const quantityError = lineError("quantity");
  const unitPriceError = lineError("unitPrice");
  const uomError = lineError("uom");
  const varianceBadges = hasSubItems
    ? []
    : purchaseOrderVarianceBadges(
        {
          quantityScaled: scaledQuantity(item.qty),
          unitPriceMinor: item.unitPrice.trim() === "" ? null : sellUnit,
          quotedUnitPriceMinor: item.quotedUnitPriceMinor,
          remainingQuantityScaled: item.remainingQuantityScaled,
        },
        currency
      );
  const removeLineLabel = hasSubItems
    ? `Delete split line ${index + 1}`
    : `Delete line ${index + 1}`;
  const removeLineTitle = hasSubItems
    ? `Delete split line ${index + 1} and all its sub-items`
    : `Delete line ${index + 1}`;
  const removeLineTitleWithBought =
    boughtQuantityScaled !== undefined && boughtQuantityScaled > 0
      ? `${removeLineTitle} — Bought ${formatQuantityScaled(
          boughtQuantityScaled
        )}; the line keeps its number so the bought history stays with this product.`
      : removeLineTitle;
  const {
    onClick: handleRowClick,
    onMouseDown: handleRowMouseDown,
    onCheckboxClick: handleSelectGesture,
    onCheckboxKeyDown: handleSelectKeyDown,
  } = rowSelectionHandlers(
    selectionEnabled,
    onSelectRow === undefined
      ? undefined
      : (gesture) => onSelectRow(lineRowKey(item.key), index, gesture)
  );
  const selected = selectionState === "checked";

  const menuItems: RowMenuItem[] = lineMenuItems({
    hasSubItems,
    allowMerge: allowMergeSubItems,
    onAddSubItem: () => onAddSubRow(item.key),
    onAddDescriptionLine: () => {
      if (!showPanel) onTogglePanel(item.key, item.bullets.length > 0);
      onAddBullet(item.key);
    },
    onSplit: () => onEnableSubItems(item.key),
    onMerge: () => onDisableSubItems(item.key),
  });
  menuItems.push({
    id: "delete",
    label: "Delete",
    ariaLabel: removeLineLabel,
    title: removeLineTitleWithBought,
    disabled: !canRemove,
    tone: "danger",
    onSelect: () => {
      // Removing a row through a menu unmounts the menu item; hand focus to
      // the next line's description first, as the old inline button did.
      if (typeof document !== "undefined") {
        const rows = Array.from(
          document.querySelectorAll<HTMLElement>("[data-item-key]")
        );
        const at = rows.findIndex(
          (row) => row.getAttribute("data-item-key") === String(item.key)
        );
        const nextRow = at >= 0 ? rows[at + 1] : undefined;
        nextRow
          ?.querySelector<HTMLElement>(
            '[aria-label^="Description for line"]'
          )
          ?.focus();
      }
      onRemoveItem(item.key);
    },
  });

  const detailCount = item.bullets.length;
  const hasBought =
    boughtQuantityScaled !== undefined && boughtQuantityScaled > 0;
  const hasMeta =
    (resolvedMeta !== undefined && resolvedMeta !== null) ||
    varianceBadges.length > 0 ||
    hasBought ||
    detailCount > 0;
  const rowErrors: Array<{ invalidField: string; message: string }> = [];
  for (const [field, message] of [
    ["description", descriptionError],
    ["uom", uomError],
    ["quantity", quantityError],
    ["unitPrice", unitPriceError],
  ] as const) {
    if (message !== null) {
      rowErrors.push({ invalidField: lineInvalidField(field), message });
    }
  }

  let rowClassName = `relative flex flex-col gap-2 px-4 py-3 transition-colors duration-150 @3xl:gap-y-2 ${PO_LINE_GRID}`;
  rowClassName += selected
    ? " bg-accent-50 hover:bg-accent-50"
    : " hover:bg-paper-subtle/50";
  if (!inAggregate) {
    rowClassName += " first:rounded-t-[11px]";
  }
  if (tone === "error") rowClassName += " ring-1 ring-inset ring-danger-300";
  if (selectionEnabled) rowClassName += " group/row";

  return (
    <div
      className={rowClassName}
      data-item-key={item.key}
      data-row-select={selectionEnabled ? "" : undefined}
      data-selected={selected ? "true" : undefined}
      data-tone={tone}
      data-in-aggregate={inAggregate ? "" : undefined}
      onClick={selectionEnabled ? handleRowClick : undefined}
      onMouseDown={selectionEnabled ? handleRowMouseDown : undefined}
    >
      {selected ? (
        <span
          aria-hidden="true"
          data-selection-bar=""
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-accent-600"
        />
      ) : null}
      {tone === "error" ? (
        <span
          aria-hidden="true"
          data-tone-bar="error"
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-danger-500"
        />
      ) : tone === "warning" ? (
        <span
          aria-hidden="true"
          data-tone-bar="warning"
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-internal-400"
        />
      ) : tone === "matched" ? (
        <span
          aria-hidden="true"
          data-tone-bar="matched"
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-success-500"
        />
      ) : null}

      {/* #739: stacked, the number and ⋯ share the top line and the wrapping
          description takes the full card width under them (as the quotation
          rows do). Visual order only; DOM and Tab order are unchanged. */}
      <div className="flex flex-wrap items-start gap-x-2 gap-y-1 @3xl:contents">
        <LeadCell
          number={String(index + 1)}
          selection={
            selectionEnabled
              ? {
                  label: `Select line ${index + 1}`,
                  state: selectionState,
                  onClick: handleSelectGesture,
                  onKeyDown: handleSelectKeyDown,
                }
              : undefined
          }
        />
        <div className={`order-last min-w-0 basis-full @3xl:order-none @3xl:row-start-1 ${PO_LINE_WIDE_SPAN}`}>
          <DescriptionField
            data-grid-cell=""
            data-grid-row={index}
            data-grid-col={0}
            aria-label={`Description for line ${index + 1}`}
            placeholder="Service or product description"
            value={item.description}
            {...invalidFieldAttrs(descriptionError, lineInvalidField("description"))}
            onValueChange={(value) => onChange(item.key, "description", value)}
            onPaste={onPasteItems === undefined ? undefined : (event) => onPasteItems(item.key, event)}
            onFocus={() => onLineFieldFocus?.(item.key, "description")}
            onBlur={() => onLineFieldBlur?.(item.key, "description")}
            className={`${
              descriptionError === null
                ? descriptionCellClass
                : invalidCellClass(descriptionCellClass)
            }${hasSubItems ? " font-medium" : ""}`}
          />
        </div>
        <div className="ml-auto flex h-9 items-center justify-end @3xl:col-start-7 @3xl:row-start-1 @3xl:ml-0">
          <RowMenu label={`line ${index + 1}`} items={menuItems} />
        </div>
      </div>

      {hasSubItems ? (
        <GridField
          label="Total"
          className="flex items-center justify-between gap-3 @3xl:col-start-6 @3xl:row-start-2 @3xl:block"
        >
          <GridAmount value={formatMoney(currency, totalMinor)} emphasis="line" />
        </GridField>
      ) : (
        <div className="grid grid-cols-2 items-start gap-x-3 gap-y-2 @3xl:contents">
          <GridField label="UoM" className="@3xl:col-start-3 @3xl:row-start-2">
            <UoMSelect
              value={item.uom}
              options={uomOptions}
              pendingLabel={uomPendingLabel}
              ariaLabel={`Unit of measure for line ${index + 1}`}
              error={uomError}
              invalidField={lineInvalidField("uom")}
              onChange={(value) => {
                onChange(item.key, "uom", value);
                onLineSelectCommit?.(item.key, "uom", value);
              }}
              onFocus={() => onLineFieldFocus?.(item.key, "uom")}
              onBlur={() => onLineFieldBlur?.(item.key, "uom")}
              dataAttrs={{
                "data-grid-cell": "",
                "data-grid-row": index,
                "data-grid-col": 1,
              }}
            />
          </GridField>

          <GridField label="Qty" className="@3xl:col-start-4 @3xl:row-start-2">
            <input
              type="text"
              data-grid-cell=""
              data-grid-row={index}
              data-grid-col={2}
              inputMode="decimal"
              aria-label={`Quantity for line ${index + 1}`}
              placeholder="1"
              value={item.qty}
              {...invalidFieldAttrs(quantityError, lineInvalidField("quantity"))}
              onChange={(event) =>
                onChange(
                  item.key,
                  "qty",
                  sanitizeQuantityInput(event.target.value)
                )
              }
              onPaste={(event) => {
                event.preventDefault();
                const raw = event.clipboardData?.getData("text") ?? "";
                onChange(item.key, "qty", sanitizeQuantityInput(raw));
              }}
              onFocus={() => onLineFieldFocus?.(item.key, "quantity")}
              onBlur={() => onLineFieldBlur?.(item.key, "quantity")}
              className={`${
                quantityError === null
                  ? gridCellClass
                  : invalidCellClass(gridCellClass)
              } text-right tnum`}
            />
          </GridField>

          <GridField
            label="Unit price"
            className="@3xl:col-start-5 @3xl:row-start-2"
          >
            <input
              type="text"
              data-grid-cell=""
              data-grid-row={index}
              data-grid-col={3}
              inputMode="numeric"
              aria-label={`Unit price for line ${index + 1}`}
              placeholder="0"
              value={formatMoneyInput(currency, item.unitPrice)}
              {...invalidFieldAttrs(unitPriceError, lineInvalidField("unitPrice"))}
              onChange={(event) =>
                onChange(
                  item.key,
                  "unitPrice",
                  parseMoneyKeystroke(currency, event.target.value)
                )
              }
              onPaste={(event) => {
                event.preventDefault();
                const raw = event.clipboardData?.getData("text") ?? "";
                onChange(
                  item.key,
                  "unitPrice",
                  parseMoneyKeystroke(currency, raw)
                );
              }}
              onFocus={() => onLineFieldFocus?.(item.key, "unitPrice")}
              onBlur={() => onLineFieldBlur?.(item.key, "unitPrice")}
              className={`${
                unitPriceError === null
                  ? gridCellClass
                  : invalidCellClass(gridCellClass)
              } text-right tnum`}
            />
          </GridField>

          <GridField label="Total" className="@3xl:col-start-6 @3xl:row-start-2">
            <GridAmount value={formatMoney(currency, totalMinor)} emphasis="line" />
          </GridField>
        </div>
      )}

      <RowErrors errors={rowErrors} />

      {hasMeta ? (
        <div
          data-po-row-meta=""
          className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-caption text-ink-500 @3xl:col-start-2 @3xl:row-start-2 @3xl:min-h-9"
        >
          {resolvedMeta}
          {varianceBadges.length > 0 ? <VarianceBadges badges={varianceBadges} /> : null}
          <BoughtBadge
            quantityScaled={boughtQuantityScaled}
            what={`line ${index + 1}`}
          />
          {detailCount > 0 ? (
            <DetailLinesToggle
              count={detailCount}
              expanded={showPanel}
              onToggle={() =>
                onTogglePanel(
                  item.key,
                  item.subItems.length > 0 || item.bullets.length > 0
                )
              }
            />
          ) : null}
        </div>
      ) : null}

      {!hasSubItems && showPanel ? (
        <div className={`min-w-0 ${PO_LINE_WIDE_SPAN}`}>
          <DetailLines
            lines={item.bullets}
            addLabel="Add description line"
            placeholder="Description line"
            ariaLabel={(position) =>
              `Description line ${position} for line ${index + 1}`
            }
            onAdd={() => onAddBullet(item.key)}
            onRemove={(bulletIndex) => onRemoveBullet(item.key, bulletIndex)}
            onChange={(bulletIndex, value) =>
              onBulletChange(item.key, bulletIndex, value)
            }
          />
        </div>
      ) : null}

      {hasSubItems && showPanel ? (
        <div
          data-po-sub-list=""
          className="min-w-0 @3xl:col-start-1 @3xl:col-end-8"
          onFocusCapture={() => setSubListFocused(true)}
          onBlurCapture={(event) => {
            const next = event.relatedTarget as Node | null;
            if (next === null || !event.currentTarget.contains(next)) {
              setSubListFocused(false);
            }
          }}
        >
          <div className="relative">
            {item.subItems.map((sub, subIndex) => (
              <PoSubRow
                key={sub.id}
                itemKey={item.key}
                item={item}
                sub={sub}
                subIndex={subIndex}
                index={index}
                canMoveUp={subIndex > 0}
                canMoveDown={subIndex < item.subItems.length - 1}
                currency={currency}
                uomOptions={uomOptions}
                uomPendingLabel={uomPendingLabel}
                meta={renderSubItemMeta?.(item, sub, index, subIndex)}
                fieldError={fieldError}
                boughtQuantityScaled={
                  boughtFor !== undefined ? boughtFor(item.no, sub.no) : undefined
                }
                onFieldFocus={onLineFieldFocus}
                onFieldBlur={onLineFieldBlur}
                onSelectCommit={onLineSelectCommit}
                selection={
                  subSelectionEnabled && onSelectRow !== undefined
                    ? {
                        state: subSelection?.get(sub.id)?.state,
                        bullets: subSelection?.get(sub.id)?.bullets ?? [],
                        select: (rowKey, gesture) => onSelectRow(rowKey, index, gesture),
                      }
                    : undefined
                }
                onPatch={(patch) => onPatchSubRow(item.key, sub.id, patch)}
                onRemove={() => onRemoveSubRow(item.key, sub.id)}
                onMove={(direction) => onMoveSubRow(item.key, sub.id, direction)}
                onAddBullet={() => onAddSubBullet(item.key, sub.id)}
                onRemoveBullet={(bulletIndex) =>
                  onRemoveSubBullet(item.key, sub.id, bulletIndex)
                }
                onBulletChange={(bulletIndex, value) =>
                  onSubBulletChange(item.key, sub.id, bulletIndex, value)
                }
              />
            ))}
          </div>
          <div className={`${PO_LINE_GRID} mt-1`}>
            <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 @3xl:row-start-1 ${PO_LINE_WIDE_SPAN}`}>
              <button
                type="button"
                onClick={() => onAddSubRow(item.key)}
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-caption text-ink-500 transition-colors duration-150 hover:bg-paper-muted hover:text-ink-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
              >
                <svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                  <path d="M8 3.333v9.334M3.333 8h9.334" />
                </svg>
                Add sub-item
              </button>
              {allowMergeSubItems ? (
                <button
                  type="button"
                  onClick={() => onDisableSubItems(item.key)}
                  title="The sub-item descriptions return as description lines; quantities, costs and margins are discarded."
                  className="inline-flex h-7 items-center rounded-md px-1.5 text-caption text-ink-400 transition-colors duration-150 hover:bg-paper-muted hover:text-danger-600 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                >
                  Convert back to a plain line
                </button>
              ) : null}
            </div>
          </div>
          {onPasteSubRows !== undefined &&
          (subListFocused || item.subItems.length === 0) ? (
            <div className={`${PO_LINE_GRID} mt-1`}>
              <textarea
                value=""
                onChange={() => undefined}
                rows={1}
                aria-label={`Paste sub-item rows for line ${index + 1}`}
                placeholder="Or paste rows from Excel: description, qty, UoM, unit price"
                onPaste={(event) => onPasteSubRows(item.key, event)}
                className="block h-8 w-full resize-none rounded-md border border-dashed border-rule-strong bg-white/70 px-2.5 py-1.5 text-caption text-ink-500 outline-hidden transition-colors duration-150 placeholder:text-ink-400 hover:border-ink-300 focus:border-accent-400 @3xl:col-start-2 @3xl:col-end-7 @3xl:row-start-1"
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

/**
 * #722: one sub-item row inside the split line's panel. It uses the same
 * column template as its parent so every field lines up; the description
 * carries the thin tree guide.
 */
function PoSubRow({
  itemKey,
  item,
  sub,
  subIndex,
  index,
  canMoveUp,
  canMoveDown,
  currency,
  uomOptions,
  uomPendingLabel,
  meta,
  fieldError,
  boughtQuantityScaled,
  onFieldFocus,
  onFieldBlur,
  onSelectCommit,
  selection,
  onPatch,
  onRemove,
  onMove,
  onAddBullet,
  onRemoveBullet,
  onBulletChange,
}: {
  itemKey: number;
  item: EditorItem;
  sub: EditorSubItem;
  subIndex: number;
  index: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  currency: CurrencyInfo;
  uomOptions: readonly { value: string; label: string }[];
  uomPendingLabel?: string;
  meta?: React.ReactNode;
  fieldError?: ItemFieldError;
  boughtQuantityScaled?: number;
  onFieldFocus?: (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => void;
  onFieldBlur?: (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => void;
  onSelectCommit?: (
    itemKey: number,
    field: EditorLineField,
    value: string,
    subId?: number
  ) => void;
  /** #747: present when sub-items are selectable. */
  selection?: SubRowSelection;
  onPatch: (patch: Partial<EditorSubItem>) => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
  onAddBullet: () => void;
  onRemoveBullet: (bulletIndex: number) => void;
  onBulletChange: (bulletIndex: number, value: string) => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [focusTick, setFocusTick] = useState(0);
  const label = `sub-item ${subIndex + 1} of line ${index + 1}`;
  const sellUnit = subItemSellUnit(sub);
  const sellTotal = quantityTimes(sellUnit, sub.qty);
  const hasDetails = sub.bullets.length > 0;
  const subError = (field: ItemField): string | null =>
    fieldError?.(item, sub, field) ?? null;
  const subInvalidField = (field: ItemField): string =>
    `line-${item.key}-${sub.no}-${field}`;
  const descriptionError = subError("description");
  const quantityError = subError("quantity");
  const unitPriceError = subError("unitPrice");
  const uomError = subError("uom");
  const varianceBadges = purchaseOrderVarianceBadges(
    {
      quantityScaled: scaledQuantity(sub.qty),
      unitPriceMinor: sub.unitCost.trim() === "" ? null : sellUnit,
      quotedUnitPriceMinor: sub.quotedUnitPriceMinor,
      remainingQuantityScaled: sub.remainingQuantityScaled,
    },
    currency
  );
  const removeTitle =
    boughtQuantityScaled !== undefined && boughtQuantityScaled > 0
      ? `Delete ${label} — Bought ${formatQuantityScaled(
          boughtQuantityScaled
        )}; the sub-item keeps its number so the bought history stays with this product.`
      : `Delete ${label}`;
  const addDetailLine = () => {
    setDetailsOpen(true);
    onAddBullet();
    setFocusTick((tick) => tick + 1);
  };
  const menuItems: RowMenuItem[] = [
    {
      id: "move-up",
      label: "Move up",
      ariaLabel: `Move ${label} up`,
      disabled: !canMoveUp,
      onSelect: () => onMove(-1),
    },
    {
      id: "move-down",
      label: "Move down",
      ariaLabel: `Move ${label} down`,
      disabled: !canMoveDown,
      onSelect: () => onMove(1),
    },
    {
      id: "add-sub-sub-item",
      label: "Add sub-sub-item",
      onSelect: addDetailLine,
    },
    {
      id: "delete",
      label: "Delete",
      ariaLabel: `Delete ${label}`,
      title: removeTitle,
      tone: "danger",
      onSelect: onRemove,
    },
  ];
  const hasBought =
    boughtQuantityScaled !== undefined && boughtQuantityScaled > 0;
  const hasMeta =
    (meta !== undefined && meta !== null) ||
    varianceBadges.length > 0 ||
    hasBought ||
    hasDetails;
  const rowErrors: Array<{ invalidField: string; message: string }> = [];
  for (const [field, message] of [
    ["description", descriptionError],
    ["uom", uomError],
    ["quantity", quantityError],
    ["unitPrice", unitPriceError],
  ] as const) {
    if (message !== null) {
      rowErrors.push({ invalidField: subInvalidField(field), message });
    }
  }
  // #747: the quotation's sub-item grammar. Below the grid a sub-item is a
  // nested card (a left rule says "inside the line above"); at grid widths a
  // dashed rule above it and its N.M number do, and every column keeps the
  // line's edges, so the description is as wide as the quotation's.

  const subKey = subRowKey(itemKey, sub.id);
  const lead =
    selection === undefined
      ? undefined
      : rowSelection(subKey, `Select ${label}`, selection.state, selection.select);
  const selected = selection?.state === "checked";
  return (
    <div
      className={`relative flex flex-col gap-2 border-l border-rule-strong py-2 pl-3 transition-colors duration-150 @3xl:-mx-4 @3xl:gap-y-2 @3xl:border-l-0 @3xl:px-4 @3xl:py-2.5 @3xl:before:pointer-events-none @3xl:before:absolute @3xl:before:inset-x-4 @3xl:before:top-0 @3xl:before:border-t @3xl:before:border-dashed @3xl:before:border-rule ${PO_LINE_GRID}${
        lead === undefined ? "" : " group/row"
      }${selected ? " bg-accent-50" : ""}`}
      data-po-sub-row=""
      data-row-select={lead === undefined ? undefined : ""}
      data-selected={selected ? "true" : undefined}
      onClick={lead?.onRowClick}
      onMouseDown={lead?.onRowMouseDown}
    >
      {selected ? (
        <span
          aria-hidden="true"
          data-selection-bar=""
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-accent-600"
        />
      ) : null}
      {/* #739: stacked, the number and ⋯ share the top line and the wrapping
          description takes the full card width under them (as the quotation
          rows do). Visual order only; DOM and Tab order are unchanged. */}
      <div className="flex flex-wrap items-start gap-x-2 gap-y-1 @3xl:contents">
        <LeadCell number={`${index + 1}.${subIndex + 1}`} selection={lead} />
        <div className={`order-last min-w-0 basis-full @3xl:order-none @3xl:row-start-1 ${PO_LINE_WIDE_SPAN}`}>
          <DescriptionField
            aria-label={`Description for ${label}`}
            placeholder="Sub-item description"
            value={sub.description}
            {...invalidFieldAttrs(descriptionError, subInvalidField("description"))}
            onValueChange={(value) => onPatch({ description: value })}
            onFocus={() => onFieldFocus?.(itemKey, "description", sub.id)}
            onBlur={() => onFieldBlur?.(itemKey, "description", sub.id)}
            className={
              descriptionError === null
                ? descriptionCellClass
                : invalidCellClass(descriptionCellClass)
            }
          />
        </div>
        <div className="ml-auto flex h-9 items-center justify-end @3xl:col-start-7 @3xl:row-start-1 @3xl:ml-0">
          <RowMenu label={label} items={menuItems} />
        </div>
      </div>

      <div className="grid grid-cols-2 items-start gap-x-3 gap-y-2 @3xl:contents">
        <GridField label="UoM" className="@3xl:col-start-3 @3xl:row-start-2">
          <UoMSelect
            value={sub.uom}
            options={uomOptions}
            pendingLabel={uomPendingLabel}
            ariaLabel={`Unit of measure for ${label}`}
            error={uomError}
            invalidField={subInvalidField("uom")}
            onChange={(value) => {
              onPatch({ uom: value });
              onSelectCommit?.(itemKey, "uom", value, sub.id);
            }}
            onFocus={() => onFieldFocus?.(itemKey, "uom", sub.id)}
            onBlur={() => onFieldBlur?.(itemKey, "uom", sub.id)}
          />
        </GridField>

        <GridField label="Qty" className="@3xl:col-start-4 @3xl:row-start-2">
          <input
            type="text"
            inputMode="decimal"
            aria-label={`Quantity for ${label}`}
            placeholder="1"
            value={sub.qty}
            {...invalidFieldAttrs(quantityError, subInvalidField("quantity"))}
            onChange={(event) =>
              onPatch({ qty: sanitizeQuantityInput(event.target.value) })
            }
            onPaste={(event) => {
              event.preventDefault();
              const raw = event.clipboardData?.getData("text") ?? "";
              onPatch({ qty: sanitizeQuantityInput(raw) });
            }}
            onFocus={() => onFieldFocus?.(itemKey, "quantity", sub.id)}
            onBlur={() => onFieldBlur?.(itemKey, "quantity", sub.id)}
            className={`${
              quantityError === null
                ? gridCellClass
                : invalidCellClass(gridCellClass)
            } text-right tnum`}
          />
        </GridField>

        <GridField label="Unit price" className="@3xl:col-start-5 @3xl:row-start-2">
          <input
            type="text"
            inputMode="numeric"
            aria-label={`Unit price for ${label}`}
            placeholder="0"
            value={formatMoneyInput(currency, sub.unitCost)}
            {...invalidFieldAttrs(unitPriceError, subInvalidField("unitPrice"))}
            onChange={(event) =>
              onPatch({
                unitCost: parseMoneyKeystroke(currency, event.target.value),
              })
            }
            onPaste={(event) => {
              event.preventDefault();
              const raw = event.clipboardData?.getData("text") ?? "";
              onPatch({ unitCost: parseMoneyKeystroke(currency, raw) });
            }}
            onFocus={() => onFieldFocus?.(itemKey, "unitPrice", sub.id)}
            onBlur={() => onFieldBlur?.(itemKey, "unitPrice", sub.id)}
            className={`${
              unitPriceError === null
                ? gridCellClass
                : invalidCellClass(gridCellClass)
            } text-right tnum`}
          />
        </GridField>

        <GridField label="Total" className="@3xl:col-start-6 @3xl:row-start-2">
          <GridAmount value={formatMoney(currency, sellTotal)} emphasis="sub" />
        </GridField>
      </div>

      <RowErrors errors={rowErrors} />

      {hasMeta ? (
        <div
          data-po-row-meta=""
          className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-caption text-ink-500 @3xl:col-start-2 @3xl:row-start-2 @3xl:min-h-9"
        >
          {meta}
          {varianceBadges.length > 0 ? <VarianceBadges badges={varianceBadges} /> : null}
          <BoughtBadge quantityScaled={boughtQuantityScaled} what={label} />
          {hasDetails ? (
            <DetailLinesToggle
              count={sub.bullets.length}
              noun=" sub-sub-item"
              expanded={detailsOpen}
              onToggle={() => setDetailsOpen((open) => !open)}
            />
          ) : null}
        </div>
      ) : null}

      {hasDetails && detailsOpen ? (
        <DetailLines
            layout={{
              container: "min-w-0 @3xl:col-start-1 @3xl:col-end-8",
              grid: PO_LINE_GRID,
              span: PO_LINE_WIDE_SPAN,
            }}
            selectLine={
              selection === undefined
                ? undefined
                : (bulletIndex) =>
                    rowSelection(
                      subSubRowKey(itemKey, sub.id, bulletIndex),
                      `Select sub-sub-item ${bulletIndex + 1} for ${label}`,
                      selection.bullets[bulletIndex],
                      selection.select
                    )
            }
            lines={sub.bullets}
            focusTick={focusTick}
            placeholder="Sub-sub-item: what this includes"
            ariaLabel={(position) => `Sub-sub-item ${position} for ${label}`}
            onRemove={onRemoveBullet}
            onChange={onBulletChange}
          />
      ) : null}
    </div>
  );
}

/** The on/off switch the quotation grid uses for margin, discount and the
 *  split line's customer-copy choice. */
function ToggleSwitch({
  checked,
  label,
  onToggle,
  tutorialAnchor,
}: {
  checked: boolean;
  label: string;
  onToggle: () => void;
  tutorialAnchor?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-tutorial={tutorialAnchor}
      onClick={onToggle}
      className={`relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full border transition-colors duration-200 ease-out-quart focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/50 ${
        checked
          ? "border-accent-700 bg-accent-600"
          : "border-rule-strong bg-paper-sunk"
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(60,52,34,0.25)] transition-transform duration-200 ease-out-quart ${
          checked ? "translate-x-[18px]" : "translate-x-[2px]"
        }`}
      />
    </button>
  );
}

/**
 * A switch and its percent as one 36px control (margin, discount). Percents
 * are counts, not money: digit-strip is correct here -- parseMoneyInput(USD,
 * "15") is 1500, which would clamp every percent to its ceiling.
 */
function PercentToggle({
  enabled,
  percent,
  max,
  switchLabel,
  inputLabel,
  onToggle,
  onPercent,
  gridCell,
  tutorialAnchor,
  onFocus,
  onBlur,
}: {
  enabled: boolean;
  percent: string;
  max: number;
  switchLabel: string;
  inputLabel: string;
  onToggle: () => void;
  onPercent: (value: string) => void;
  /** Main-line cells take part in grid navigation; sub-item cells do not. */
  gridCell?: { row: number; col: number };
  tutorialAnchor?: string;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  return (
    <div className="flex h-9 items-center gap-1">
      <ToggleSwitch
        checked={enabled}
        label={switchLabel}
        onToggle={onToggle}
        tutorialAnchor={tutorialAnchor}
      />
      <div
        className={`flex h-9 min-w-0 flex-1 items-center rounded-md border px-2 transition-colors duration-150 ${
          enabled
            ? "border-rule bg-white focus-within:border-accent-400 focus-within:ring-2 focus-within:ring-accent-500/20"
            : "border-rule bg-paper-subtle"
        }`}
      >
        <input
          type="text"
          {...(gridCell === undefined
            ? {}
            : {
                "data-grid-cell": "",
                "data-grid-row": gridCell.row,
                "data-grid-col": gridCell.col,
              })}
          inputMode="numeric"
          aria-label={inputLabel}
          // Off and never set reads as a quiet dash, not a column of "0 %";
          // a percent kept while switched off still shows, greyed.
          value={!enabled && parseIntOrZero(percent) === 0 ? "" : percent}
          placeholder="–"
          disabled={!enabled}
          onFocus={onFocus}
          onBlur={onBlur}
          onChange={(event) =>
            onPercent(
              Math.min(
                parseIntOrZero(event.target.value.replace(/\D/g, "")),
                max
              ).toString()
            )
          }
          className="w-full min-w-0 flex-1 bg-transparent text-right text-body tnum tabular-nums text-ink-900 outline-hidden placeholder:text-ink-350 disabled:text-ink-350"
        />
        <span className="ml-0.5 shrink-0 text-body text-ink-400">%</span>
      </div>
    </div>
  );
}

/** The signed profit of a line or sub-item: line total, red when a discount
 *  takes it below cost. Internal to the editor; never printed. */
function signedProfit(currency: CurrencyInfo, profit: number): string {
  if (profit === 0) return "–";
  return `${profit < 0 ? "−" : "+"}${formatMoney(currency, Math.abs(profit))}`;
}

/** Sells for: the total on the inputs' 36px line, with the per-unit price in
 *  its tooltip and a quiet "was" caption when a discount applies. */
function SellsFor({
  currency,
  total,
  unit,
  listTotal,
  discounted,
  emphasis,
}: {
  currency: CurrencyInfo;
  total: number;
  unit: number;
  listTotal: number;
  discounted: boolean;
  emphasis: "line" | "sub";
}) {
  return (
    <>
      <GridAmount
        value={formatMoney(currency, total)}
        emphasis={emphasis}
        title={`${formatMoney(currency, unit)} per unit`}
      />
      {discounted ? (
        <p
          data-quote-was=""
          title={`${formatMoney(currency, listTotal - total)} off the list price`}
          className="tnum whitespace-nowrap text-right text-caption tabular-nums text-ink-400"
        >
          was {formatMoney(currency, listTotal)}
        </p>
      ) : null}
    </>
  );
}

const quoteRowGrid = `relative flex flex-col gap-2 px-4 py-2.5 @3xl:gap-y-2 ${QUOTE_LINE_GRID}`;

/**
 * #735: one quotation line on the two-tier grid. Tier 1 is the row number,
 * the full-width description and the ⋯ menu; tier 2 is UoM, Qty, Unit cost,
 * Margin, Discount, Profit and Sells for, each under the shared column
 * header. A split line shows its rollup on tier 2 and its sub-items below on
 * the same columns. Below @3xl each row stacks as a card with captions.
 */
const ItemRow = memo(function ItemRow({
  item,
  index,
  canRemove,
  currency,
  uomOptions,
  uomPendingLabel,
  boughtQuantityScaled,
  boughtFor,
  fieldError,
  allowMergeSubItems,
  tutorialAnchors = false,
  selectionEnabled = false,
  selectionState,
  subSelection,
  subSelectionEnabled = false,
  onSelectRow,
  onLineFieldFocus,
  onLineFieldBlur,
  onLineDiscountCommit,
  onLineSelectCommit,
  showPanel,
  onTogglePanel,
  onRemoveItem,
  onChange,
  onAddBullet,
  onRemoveBullet,
  onBulletChange,
  onEnableSubItems,
  onDisableSubItems,
  onAddSubRow,
  onRemoveSubRow,
  onPatchSubRow,
  onMoveSubRow,
  onPasteSubRows,
  onAddSubBullet,
  onRemoveSubBullet,
  onSubBulletChange,
  onPasteItems,
}: {
  item: EditorItem;
  index: number;
  canRemove: boolean;
  currency: CurrencyInfo;
  uomOptions: readonly { value: string; label: string }[];
  uomPendingLabel?: string;
  /** #648: bought quantity for this line's stable number; undefined when the
   *  availability answer has no entry for it. */
  boughtQuantityScaled?: number;
  /** Stable bought-quantity lookup used by sub-rows. */
  boughtFor?: (no: number, subNo?: number) => number | undefined;
  fieldError?: ItemFieldError;
  allowMergeSubItems: boolean;
  tutorialAnchors?: boolean;
  /** #740: the owner wired selection, so the row shows a checkbox and takes row clicks. */
  selectionEnabled?: boolean;
  /** #747: this line's own selection state. */
  selectionState?: RowSelectionState;
  /** #747: the sub-items' and sub-sub-items' states (cached per line). */
  subSelection?: SubSelectionView;
  subSelectionEnabled?: boolean;
  onSelectRow?: (
    rowKey: string,
    index: number,
    gesture: { shift: boolean; toggle: boolean }
  ) => void;
  onLineFieldFocus?: (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => void;
  onLineFieldBlur?: (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => void;
  onLineDiscountCommit?: (
    itemKey: number,
    enabled: boolean,
    percent: string,
    subId?: number
  ) => void;
  onLineSelectCommit?: (
    itemKey: number,
    field: EditorLineField,
    value: string,
    subId?: number
  ) => void;
  showPanel: boolean;
  onTogglePanel: (key: number, defaultOpen: boolean) => void;
  onRemoveItem: (key: number) => void;
  onChange: (key: number, field: keyof EditorItem, value: string | string[] | boolean) => void;
  onAddBullet: (key: number) => void;
  onRemoveBullet: (key: number, bulletIndex: number) => void;
  onBulletChange: (key: number, bulletIndex: number, value: string) => void;
  onEnableSubItems: (key: number) => void;
  onDisableSubItems: (key: number) => void;
  onAddSubRow: (key: number) => void;
  onRemoveSubRow: (key: number, subId: number) => void;
  onPatchSubRow: (key: number, subId: number, patch: Partial<EditorSubItem>) => void;
  onMoveSubRow: (key: number, subId: number, direction: -1 | 1) => void;
  onPasteSubRows?: (key: number, event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onAddSubBullet: (key: number, subId: number) => void;
  onRemoveSubBullet: (key: number, subId: number, bulletIndex: number) => void;
  onSubBulletChange: (key: number, subId: number, bulletIndex: number, value: string) => void;
  onPasteItems?: (key: number, event: React.ClipboardEvent<HTMLElement>) => void;
}) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const hasSubItems = item.subItems.length > 0;
  const number = index + 1;
  // Issue #607: only the Quotation tour's practice editor marks the first
  // line, and only the first line, so each guided step resolves to one control.
  const tourLine = tutorialAnchors && index === 0;
  const rollup = hasSubItems ? subItemsRollup(item.subItems) : null;
  const unitCost = parseIntOrZero(item.unitPrice);
  // Margin first, then the row's own discount, matching backend/builder.go.
  const listUnit = applyMargin(
    unitCost,
    parseIntOrZero(item.marginPercent),
    item.marginEnabled
  );
  const sellUnit = applyDiscount(
    listUnit,
    parseIntOrZero(item.discountPercent),
    item.discountEnabled
  );
  const sellTotal = quantityTimes(sellUnit, item.qty);
  // Signed: a discount below cost is a loss, and hiding that is worse than
  // showing an ugly number.
  const profit =
    rollup !== null
      ? rollup.sell - rollup.cost
      : sellTotal - quantityTimes(unitCost, item.qty);
  const loss = profit < 0;
  const lineError = (field: ItemField): string | null =>
    fieldError?.(item, null, field) ?? null;
  const lineInvalidField = (field: ItemField): string =>
    `line-${item.key}-${field}`;
  const descriptionError = lineError("description");
  const quantityError = lineError("quantity");
  const unitPriceError = lineError("unitPrice");
  const uomError = lineError("uom");
  const rowErrors: Array<{ invalidField: string; message: string }> = [];
  for (const [field, message] of [
    ["description", descriptionError],
    ["uom", uomError],
    ["quantity", quantityError],
    ["unitPrice", unitPriceError],
  ] as const) {
    if (message !== null) {
      rowErrors.push({ invalidField: lineInvalidField(field), message });
    }
  }
  const gridCell = (col: number) => ({
    "data-grid-cell": "",
    "data-grid-row": index,
    "data-grid-col": col,
  });

  // #580: the parent control removes the whole split line, so its name says
  // so; a sub-item has its own distinct control further down.
  const removeLineLabel = hasSubItems
    ? `Delete split line ${number}`
    : `Delete line ${number}`;
  const removeLineTitle = hasSubItems
    ? `Delete split line ${number} and all its sub-items`
    : `Delete line ${number}`;
  // #648: removing a bought line is allowed, but the control says what is at
  // stake first. The number is kept, so the bought history still points here.
  const hasBought =
    boughtQuantityScaled !== undefined && boughtQuantityScaled > 0;
  const removeLineTitleWithBought = hasBought
    ? `${removeLineTitle} — Bought ${formatQuantityScaled(
        boughtQuantityScaled
      )}; the line keeps its number so the bought history stays with this product.`
    : removeLineTitle;
  const togglePanel = () =>
    onTogglePanel(item.key, item.subItems.length > 0 || item.bullets.length > 0);

  const menuItems: RowMenuItem[] = lineMenuItems({
    hasSubItems,
    allowMerge: allowMergeSubItems,
    onAddSubItem: () => {
      if (!showPanel) togglePanel();
      onAddSubRow(item.key);
    },
    onAddDescriptionLine: () => {
      if (!showPanel) togglePanel();
      onAddBullet(item.key);
    },
    onSplit: () => onEnableSubItems(item.key),
    onMerge: () => onDisableSubItems(item.key),
  });
  menuItems.push({
    id: "delete",
    label: "Delete",
    ariaLabel: removeLineLabel,
    title: removeLineTitleWithBought,
    disabled: !canRemove,
    tone: "danger",
    onSelect: () => {
      // The menu item unmounts with the row; hand focus to the neighbouring
      // line's description first, as the old inline button's removal did.
      const row = rowRef.current;
      const neighbour =
        row?.nextElementSibling ?? row?.previousElementSibling ?? null;
      neighbour
        ?.querySelector<HTMLElement>('[data-grid-col="0"]')
        ?.focus();
      onRemoveItem(item.key);
    },
  });

  const {
    onClick: handleRowClick,
    onMouseDown: handleRowMouseDown,
    onCheckboxClick: handleSelectGesture,
    onCheckboxKeyDown: handleSelectKeyDown,
  } = rowSelectionHandlers(
    selectionEnabled,
    onSelectRow === undefined
      ? undefined
      : (gesture) => onSelectRow(lineRowKey(item.key), index, gesture)
  );
  const selected = selectionState === "checked";
  const selectionBar = selected ? (
    <span
      aria-hidden="true"
      data-selection-bar=""
      className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-accent-600"
    />
  ) : null;

  const tier1 = (
    // Stacked (below 48rem): number and ⋯ share the top line and the
    // description takes the full card width under them. Visual order only;
    // the DOM (and so Tab order) is unchanged, and the grid ignores it.
    <div className="flex flex-wrap items-start gap-x-2 gap-y-1 @3xl:contents">
      <LeadCell
        number={String(number)}
        selection={
          selectionEnabled
            ? {
                label: `Select line ${number}`,
                state: selectionState,
                onClick: handleSelectGesture,
                onKeyDown: handleSelectKeyDown,
              }
            : undefined
        }
      />
      <div className={`order-last min-w-0 basis-full @3xl:order-none @3xl:row-start-1 ${QUOTE_LINE_WIDE_SPAN}`}>
        <DescriptionField
          {...gridCell(0)}
          aria-label={`Description for line ${number}`}
          placeholder="Service or product description, or paste from Excel for multiple lines"
          value={item.description}
          {...invalidFieldAttrs(descriptionError, lineInvalidField("description"))}
          onValueChange={(value) => onChange(item.key, "description", value)}
          onPaste={onPasteItems === undefined ? undefined : (event) => onPasteItems(item.key, event)}
          onFocus={() => onLineFieldFocus?.(item.key, "description")}
          onBlur={() => onLineFieldBlur?.(item.key, "description")}
          className={`${
            descriptionError === null
              ? descriptionCellClass
              : invalidCellClass(descriptionCellClass)
          }${hasSubItems ? " font-medium" : ""}`}
        />
      </div>
      <div className="ml-auto flex h-9 items-center justify-end @3xl:col-start-9 @3xl:row-start-1 @3xl:ml-0">
        <RowMenu
          label={`line ${number}`}
          items={menuItems}
          tutorialAnchor={tourLine ? "quotation-line-split" : undefined}
        />
      </div>
    </div>
  );

  const metaStrip =
    hasBought || (!hasSubItems && item.bullets.length > 0) ? (
      <div
        data-quote-row-meta=""
        className={`flex flex-wrap items-center gap-x-2 gap-y-1.5 text-caption text-ink-500 ${QUOTE_LINE_WIDE_SPAN}`}
      >
        <BoughtBadge
          quantityScaled={boughtQuantityScaled}
          what={`line ${number}`}
        />
        {!hasSubItems && item.bullets.length > 0 ? (
          <DetailLinesToggle
            count={item.bullets.length}
            expanded={showPanel}
            onToggle={togglePanel}
          />
        ) : null}
      </div>
    ) : null;

  if (hasSubItems && rollup !== null) {
    const count = item.subItems.length;
    return (
      <div
        ref={rowRef}
        data-quote-line={item.key}
        data-selected={selected ? "true" : undefined}
        data-tutorial={tourLine ? "quotation-line-row" : undefined}
        // The entry animation keeps a transform, so every row is its own
        // stacking context; lift the row whose menu is open over the next.
        className="animate-item-in "
      >
        <div
          className={`${quoteRowGrid}${
            selectionEnabled
              ? ` group/row transition-colors duration-150 ${
                  selected ? "bg-accent-50" : "hover:bg-paper-subtle/40"
                }`
              : ""
          }`}
          data-row-select={selectionEnabled ? "" : undefined}
          onClick={selectionEnabled ? handleRowClick : undefined}
          onMouseDown={selectionEnabled ? handleRowMouseDown : undefined}
        >
          {selectionBar}
          {tier1}
          <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 @3xl:col-start-2 @3xl:col-end-5 @3xl:row-start-2">
            <button
              type="button"
              aria-expanded={showPanel}
              onClick={togglePanel}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-rule bg-paper-subtle px-2 text-caption text-ink-600 transition-colors duration-150 hover:border-ink-300 hover:text-ink-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
            >
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" className={`transition-transform duration-150 ease-out-quart ${showPanel ? "rotate-90" : ""}`}>
                <path d="M6 3.5l4 4.5-4 4.5" />
              </svg>
              <span className="tnum tabular-nums">{count}</span>
              {count === 1 ? " sub-item" : " sub-items"}
            </button>
            <span
              className="inline-flex items-center gap-2"
              title={
                item.showSubPrices
                  ? "Customer copy: the main item becomes a title and each sub-item prints its own price."
                  : "Customer copy: the full price stays on the main item; the sub-items print as unbilled scope lines."
              }
            >
              <ToggleSwitch
                checked={item.showSubPrices}
                label={`Show sub-item prices to the customer on line ${number}`}
                onToggle={() =>
                  onChange(item.key, "showSubPrices", !item.showSubPrices)
                }
              />
              <span className="whitespace-nowrap text-caption text-ink-600">
                Show prices to customer
              </span>
            </span>
          </div>
          <div className="grid grid-cols-2 items-start gap-x-3 gap-y-2 @3xl:contents">
            <GridField label="Margin" className="col-span-2 @3xl:col-span-1 @3xl:col-start-5 @3xl:row-start-2">
              <div
                className="tnum flex h-9 items-center whitespace-nowrap text-caption tabular-nums text-ink-600"
                title="Overall margin across the sub-items: total profit over total cost. Updates as the sub-items change."
              >
                {rollup.cost > 0 ? blendedMarginLabel(rollup.margin) : "–"}
              </div>
            </GridField>
            <GridField label="Profit" className="@3xl:col-start-7 @3xl:row-start-2">
              <GridAmount
                value={signedProfit(currency, profit)}
                emphasis={loss ? "loss" : "muted"}
                startWhenStacked
              />
            </GridField>
            <GridField label="Sells for" captionEnd className="@3xl:col-start-8 @3xl:row-start-2">
              <GridAmount
                value={formatMoney(currency, rollup.sell)}
                emphasis="line"
                title="The sum of the sub-items' sell prices, live as they change."
              />
            </GridField>
          </div>
          <RowErrors errors={rowErrors} span={QUOTE_LINE_WIDE_SPAN} />
          {metaStrip}
        </div>
        {showPanel ? (
          <div data-quote-sub-list="">
            {item.subItems.map((sub, subIndex) => (
              <SubRow
                key={sub.id}
                itemKey={item.key}
                item={item}
                sub={sub}
                subIndex={subIndex}
                index={index}
                canMoveUp={subIndex > 0}
                canMoveDown={subIndex < item.subItems.length - 1}
                currency={currency}
                uomOptions={uomOptions}
                uomPendingLabel={uomPendingLabel}
                fieldError={fieldError}
                boughtQuantityScaled={
                  boughtFor !== undefined ? boughtFor(item.no, sub.no) : undefined
                }
                onFieldFocus={onLineFieldFocus}
                onFieldBlur={onLineFieldBlur}
                onDiscountCommit={onLineDiscountCommit}
                onSelectCommit={onLineSelectCommit}
                selection={
                  subSelectionEnabled && onSelectRow !== undefined
                    ? {
                        state: subSelection?.get(sub.id)?.state,
                        bullets: subSelection?.get(sub.id)?.bullets ?? [],
                        select: (rowKey, gesture) => onSelectRow(rowKey, index, gesture),
                      }
                    : undefined
                }
                onPatch={(patch) => onPatchSubRow(item.key, sub.id, patch)}
                onRemove={() => onRemoveSubRow(item.key, sub.id)}
                onMove={(direction) => onMoveSubRow(item.key, sub.id, direction)}
                onAddBullet={() => onAddSubBullet(item.key, sub.id)}
                onRemoveBullet={(bulletIndex) =>
                  onRemoveSubBullet(item.key, sub.id, bulletIndex)
                }
                onBulletChange={(bulletIndex, value) =>
                  onSubBulletChange(item.key, sub.id, bulletIndex, value)
                }
              />
            ))}
            <div className={`px-4 pb-3 pt-1 ${QUOTE_LINE_GRID}`}>
              <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${QUOTE_LINE_WIDE_SPAN}`}>
                <button
                  type="button"
                  onClick={() => onAddSubRow(item.key)}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-caption text-ink-600 transition-colors duration-150 hover:bg-paper-muted hover:text-ink-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                >
                  <svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                    <path d="M8 3.333v9.334M3.333 8h9.334" />
                  </svg>
                  Add sub-item
                </button>
                {onPasteSubRows === undefined ? null : (
                  <textarea
                    value=""
                    onChange={() => undefined}
                    rows={1}
                    aria-label={`Paste sub-item rows for line ${number}`}
                    placeholder="Or paste rows from Excel: description, qty, UoM, unit cost, margin %"
                    onPaste={(event) => onPasteSubRows(item.key, event)}
                    className="block h-11 min-w-0 flex-1 basis-56 resize-none overflow-hidden whitespace-normal rounded-md border border-dashed border-rule-strong bg-white/70 px-2.5 py-1 text-caption leading-[18px] @3xl:h-7 @3xl:whitespace-nowrap text-ink-500 outline-hidden transition-colors duration-150 placeholder:text-ink-400 hover:border-ink-300 focus:border-accent-400"
                  />
                )}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      ref={rowRef}
      data-quote-line={item.key}
      data-below-cost={loss ? "" : undefined}
      data-selected={selected ? "true" : undefined}
      data-tutorial={tourLine ? "quotation-line-row" : undefined}
      className={`animate-item-in transition-colors duration-150  ${quoteRowGrid} ${
        selected
          ? "bg-accent-50"
          : loss
            ? "bg-danger-50/50"
            : "hover:bg-paper-subtle/40"
      }${selectionEnabled ? " group/row" : ""}`}
      data-row-select={selectionEnabled ? "" : undefined}
      onClick={selectionEnabled ? handleRowClick : undefined}
      onMouseDown={selectionEnabled ? handleRowMouseDown : undefined}
    >
      {selectionBar}
      {tier1}
      <div className="grid grid-cols-2 items-start gap-x-3 gap-y-2 @3xl:contents">
        <GridField label="UoM" className="@3xl:col-start-2 @3xl:row-start-2">
          <UoMSelect
            value={item.uom}
            options={uomOptions}
            pendingLabel={uomPendingLabel}
            ariaLabel={`Unit of measure for line ${number}`}
            error={uomError}
            invalidField={lineInvalidField("uom")}
            onChange={(value) => {
              onChange(item.key, "uom", value);
              onLineSelectCommit?.(item.key, "uom", value);
            }}
            onFocus={() => onLineFieldFocus?.(item.key, "uom")}
            onBlur={() => onLineFieldBlur?.(item.key, "uom")}
            dataAttrs={gridCell(1)}
          />
        </GridField>
        <GridField label="Qty" className="@3xl:col-start-3 @3xl:row-start-2">
          {/* Counts, not money: digit-strip is correct here. parseMoneyInput
              has major-unit semantics and would 100x the figure ("2" -> 200). */}
          <input
            type="text"
            {...gridCell(2)}
            inputMode="numeric"
            aria-label={`Quantity for line ${number}`}
            placeholder="1"
            value={item.qty}
            {...invalidFieldAttrs(quantityError, lineInvalidField("quantity"))}
            onChange={(event) =>
              onChange(item.key, "qty", event.target.value.replace(/\D/g, ""))
            }
            onPaste={(event) => {
              event.preventDefault();
              const raw = event.clipboardData?.getData("text") ?? "";
              onChange(item.key, "qty", raw.replace(/\D/g, ""));
            }}
            onFocus={() => onLineFieldFocus?.(item.key, "quantity")}
            onBlur={() => onLineFieldBlur?.(item.key, "quantity")}
            className={`${
              quantityError === null ? gridCellClass : invalidCellClass(gridCellClass)
            } text-right tnum`}
          />
        </GridField>
        <GridField label="Unit cost" className="col-span-2 @3xl:col-span-1 @3xl:col-start-4 @3xl:row-start-2">
          <input
            type="text"
            {...gridCell(3)}
            data-tutorial={tourLine ? "quotation-line-cost" : undefined}
            inputMode="numeric"
            aria-label={`Unit price for line ${number}`}
            placeholder="0"
            value={formatMoneyInput(currency, item.unitPrice)}
            {...invalidFieldAttrs(unitPriceError, lineInvalidField("unitPrice"))}
            onChange={(event) =>
              onChange(item.key, "unitPrice", parseMoneyKeystroke(currency, event.target.value))
            }
            onPaste={(event) => {
              event.preventDefault();
              const raw = event.clipboardData?.getData("text") ?? "";
              onChange(item.key, "unitPrice", parseMoneyKeystroke(currency, raw));
            }}
            onFocus={() => onLineFieldFocus?.(item.key, "unitPrice")}
            onBlur={() => onLineFieldBlur?.(item.key, "unitPrice")}
            className={`${
              unitPriceError === null ? gridCellClass : invalidCellClass(gridCellClass)
            } text-right tnum`}
          />
        </GridField>
        <GridField label="Margin" className="@3xl:col-start-5 @3xl:row-start-2">
          <PercentToggle
            enabled={item.marginEnabled}
            percent={item.marginPercent}
            max={MAX_MARGIN_PERCENT}
            switchLabel={`Enable profit margin for line ${number}`}
            inputLabel={`Profit margin percentage for line ${number}`}
            tutorialAnchor={tourLine ? "quotation-line-margin" : undefined}
            gridCell={{ row: index, col: 4 }}
            onToggle={() => onChange(item.key, "marginEnabled", !item.marginEnabled)}
            onPercent={(value) => onChange(item.key, "marginPercent", value)}
          />
        </GridField>
        <GridField label="Discount" className="@3xl:col-start-6 @3xl:row-start-2">
          <PercentToggle
            enabled={item.discountEnabled}
            percent={item.discountPercent}
            max={MAX_DISCOUNT_PERCENT}
            switchLabel={`Enable a discount for line ${number}`}
            inputLabel={`Discount percentage for line ${number}`}
            tutorialAnchor={tourLine ? "quotation-line-discount" : undefined}
            gridCell={{ row: index, col: 5 }}
            onFocus={() => onLineFieldFocus?.(item.key, "discount")}
            onBlur={() => onLineFieldBlur?.(item.key, "discount")}
            onToggle={() => {
              const enabled = !item.discountEnabled;
              onChange(item.key, "discountEnabled", enabled);
              onLineDiscountCommit?.(item.key, enabled, item.discountPercent);
            }}
            onPercent={(value) => onChange(item.key, "discountPercent", value)}
          />
        </GridField>
        <GridField label="Profit" className="@3xl:col-start-7 @3xl:row-start-2">
          <GridAmount
            value={signedProfit(currency, profit)}
            emphasis={loss ? "loss" : "muted"}
            startWhenStacked
          />
        </GridField>
        <GridField label="Sells for" captionEnd className="@3xl:col-start-8 @3xl:row-start-2">
          <SellsFor
            currency={currency}
            total={sellTotal}
            unit={sellUnit}
            listTotal={quantityTimes(listUnit, item.qty)}
            discounted={item.discountEnabled}
            emphasis="line"
          />
        </GridField>
      </div>
      <RowErrors errors={rowErrors} span={QUOTE_LINE_WIDE_SPAN} />
      {metaStrip}
      {showPanel ? (
        <div className={`min-w-0 ${QUOTE_LINE_WIDE_SPAN}`}>
          <DetailLines
            lines={item.bullets}
            addLabel="Add description line"
            placeholder="Description line"
            ariaLabel={(position) =>
              `Description line ${position} for line ${number}`
            }
            onAdd={() => onAddBullet(item.key)}
            onRemove={(bulletIndex) => onRemoveBullet(item.key, bulletIndex)}
            onChange={(bulletIndex, value) =>
              onBulletChange(item.key, bulletIndex, value)
            }
          />
        </div>
      ) : null}
    </div>
  );
});

/**
 * #735: one priced sub-item on the quotation grid, numbered N.M under its
 * split line, every field in the line's own column. Its detail lines are the
 * sub-sub-items: scope text with no values of their own.
 */
function SubRow({
  itemKey,
  item,
  sub,
  subIndex,
  index,
  canMoveUp,
  canMoveDown,
  currency,
  uomOptions,
  uomPendingLabel,
  fieldError,
  boughtQuantityScaled,
  onFieldFocus,
  onFieldBlur,
  onDiscountCommit,
  onSelectCommit,
  selection,
  onPatch,
  onRemove,
  onMove,
  onAddBullet,
  onRemoveBullet,
  onBulletChange,
}: {
  itemKey: number;
  item: EditorItem;
  sub: EditorSubItem;
  subIndex: number;
  index: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  currency: CurrencyInfo;
  uomOptions: readonly { value: string; label: string }[];
  uomPendingLabel?: string;
  fieldError?: ItemFieldError;
  /** #648: bought quantity for this sub-item's stable number. */
  boughtQuantityScaled?: number;
  onFieldFocus?: (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => void;
  onFieldBlur?: (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => void;
  onDiscountCommit?: (
    itemKey: number,
    enabled: boolean,
    percent: string,
    subId?: number
  ) => void;
  onSelectCommit?: (
    itemKey: number,
    field: EditorLineField,
    value: string,
    subId?: number
  ) => void;
  /** #747: present when sub-items are selectable. */
  selection?: SubRowSelection;
  onPatch: (patch: Partial<EditorSubItem>) => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
  onAddBullet: () => void;
  onRemoveBullet: (bulletIndex: number) => void;
  onBulletChange: (bulletIndex: number, value: string) => void;
}) {
  const [focusTick, setFocusTick] = useState(0);
  const unitCost = parseIntOrZero(sub.unitCost);
  const listUnit = applyMargin(
    unitCost,
    parseIntOrZero(sub.marginPercent),
    sub.marginEnabled
  );
  const sellUnit = subItemSellUnit(sub);
  const sellTotal = quantityTimes(sellUnit, sub.qty);
  const profit = sellTotal - quantityTimes(unitCost, sub.qty);
  const loss = profit < 0;
  const label = `sub-item ${subIndex + 1} of line ${index + 1}`;
  // #648: the same warning as the line's remove control -- the sub-item's
  // number is kept, so the bought history stays with this part.
  const removeTitle =
    boughtQuantityScaled !== undefined && boughtQuantityScaled > 0
      ? `Delete ${label} — Bought ${formatQuantityScaled(
          boughtQuantityScaled
        )}; the sub-item keeps its number so the bought history stays with this product.`
      : `Delete ${label}`;
  const subError = (field: ItemField): string | null =>
    fieldError?.(item, sub, field) ?? null;
  const subInvalidField = (field: ItemField): string =>
    `line-${item.key}-${sub.no}-${field}`;
  const descriptionError = subError("description");
  const quantityError = subError("quantity");
  const unitPriceError = subError("unitPrice");
  const uomError = subError("uom");
  const rowErrors: Array<{ invalidField: string; message: string }> = [];
  for (const [field, message] of [
    ["description", descriptionError],
    ["uom", uomError],
    ["quantity", quantityError],
    ["unitPrice", unitPriceError],
  ] as const) {
    if (message !== null) {
      rowErrors.push({ invalidField: subInvalidField(field), message });
    }
  }
  const menuItems: RowMenuItem[] = [
    {
      id: "move-up",
      label: "Move up",
      ariaLabel: `Move ${label} up`,
      disabled: !canMoveUp,
      onSelect: () => onMove(-1),
    },
    {
      id: "move-down",
      label: "Move down",
      ariaLabel: `Move ${label} down`,
      disabled: !canMoveDown,
      onSelect: () => onMove(1),
    },
    {
      id: "add-sub-sub-item",
      label: "Add sub-sub-item",
      onSelect: () => {
        onAddBullet();
        setFocusTick((tick) => tick + 1);
      },
    },
    {
      id: "delete",
      label: "Delete",
      ariaLabel: `Delete ${label}`,
      title: removeTitle,
      tone: "danger",
      onSelect: onRemove,
    },
  ];
  const hasBought =
    boughtQuantityScaled !== undefined && boughtQuantityScaled > 0;

  const subKey = subRowKey(itemKey, sub.id);
  const lead =
    selection === undefined
      ? undefined
      : rowSelection(subKey, `Select ${label}`, selection.state, selection.select);
  const selected = selection?.state === "checked";
  return (
    <div
      data-quote-sub-row=""
      data-below-cost={loss ? "" : undefined}
      data-row-select={lead === undefined ? undefined : ""}
      data-selected={selected ? "true" : undefined}
      onClick={lead?.onRowClick}
      onMouseDown={lead?.onRowMouseDown}
      className={`${quoteRowGrid} before:pointer-events-none before:absolute before:inset-x-4 before:top-0 before:border-t before:border-dashed before:border-rule ${
        selected ? "bg-accent-50" : loss ? "bg-danger-50/50" : ""
      }${lead === undefined ? "" : " group/row transition-colors duration-150"}`}
    >
      {selected ? (
        <span
          aria-hidden="true"
          data-selection-bar=""
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-accent-600"
        />
      ) : null}
      <div className="flex flex-wrap items-start gap-x-2 gap-y-1 @3xl:contents">
        <LeadCell number={`${index + 1}.${subIndex + 1}`} selection={lead} />
        <div className={`order-last min-w-0 basis-full @3xl:order-none @3xl:row-start-1 ${QUOTE_LINE_WIDE_SPAN}`}>
          <DescriptionField
            aria-label={`Description for ${label}`}
            placeholder="Sub-item description"
            value={sub.description}
            {...invalidFieldAttrs(descriptionError, subInvalidField("description"))}
            onValueChange={(value) => onPatch({ description: value })}
            onFocus={() => onFieldFocus?.(itemKey, "description", sub.id)}
            onBlur={() => onFieldBlur?.(itemKey, "description", sub.id)}
            className={
              descriptionError === null
                ? descriptionCellClass
                : invalidCellClass(descriptionCellClass)
            }
          />
        </div>
        <div className="ml-auto flex h-9 items-center justify-end @3xl:col-start-9 @3xl:row-start-1 @3xl:ml-0">
          <RowMenu label={label} items={menuItems} />
        </div>
      </div>
      <div className="grid grid-cols-2 items-start gap-x-3 gap-y-2 @3xl:contents">
        <GridField label="UoM" className="@3xl:col-start-2 @3xl:row-start-2">
          <UoMSelect
            value={sub.uom}
            options={uomOptions}
            pendingLabel={uomPendingLabel}
            ariaLabel={`Unit of measure for ${label}`}
            error={uomError}
            invalidField={subInvalidField("uom")}
            onChange={(value) => {
              onPatch({ uom: value });
              onSelectCommit?.(itemKey, "uom", value, sub.id);
            }}
            onFocus={() => onFieldFocus?.(itemKey, "uom", sub.id)}
            onBlur={() => onFieldBlur?.(itemKey, "uom", sub.id)}
          />
        </GridField>
        <GridField label="Qty" className="@3xl:col-start-3 @3xl:row-start-2">
          {/* Counts, not money: digit-strip stays (see the main row). */}
          <input
            type="text"
            inputMode="numeric"
            aria-label={`Quantity for ${label}`}
            placeholder="1"
            value={sub.qty}
            {...invalidFieldAttrs(quantityError, subInvalidField("quantity"))}
            onChange={(event) =>
              onPatch({ qty: event.target.value.replace(/\D/g, "") })
            }
            onPaste={(event) => {
              event.preventDefault();
              const raw = event.clipboardData?.getData("text") ?? "";
              onPatch({ qty: raw.replace(/\D/g, "") });
            }}
            onFocus={() => onFieldFocus?.(itemKey, "quantity", sub.id)}
            onBlur={() => onFieldBlur?.(itemKey, "quantity", sub.id)}
            className={`${
              quantityError === null ? gridCellClass : invalidCellClass(gridCellClass)
            } text-right tnum`}
          />
        </GridField>
        <GridField label="Unit cost" className="col-span-2 @3xl:col-span-1 @3xl:col-start-4 @3xl:row-start-2">
          <input
            type="text"
            inputMode="numeric"
            aria-label={`Unit cost for ${label}`}
            placeholder="0"
            value={formatMoneyInput(currency, sub.unitCost)}
            {...invalidFieldAttrs(unitPriceError, subInvalidField("unitPrice"))}
            onChange={(event) =>
              onPatch({ unitCost: parseMoneyKeystroke(currency, event.target.value) })
            }
            onPaste={(event) => {
              event.preventDefault();
              const raw = event.clipboardData?.getData("text") ?? "";
              onPatch({ unitCost: parseMoneyKeystroke(currency, raw) });
            }}
            onFocus={() => onFieldFocus?.(itemKey, "unitPrice", sub.id)}
            onBlur={() => onFieldBlur?.(itemKey, "unitPrice", sub.id)}
            className={`${
              unitPriceError === null ? gridCellClass : invalidCellClass(gridCellClass)
            } text-right tnum`}
          />
        </GridField>
        <GridField label="Margin" className="@3xl:col-start-5 @3xl:row-start-2">
          <PercentToggle
            enabled={sub.marginEnabled}
            percent={sub.marginPercent}
            max={MAX_MARGIN_PERCENT}
            switchLabel={`Enable profit margin for ${label}`}
            inputLabel={`Profit margin percentage for ${label}`}
            onToggle={() => onPatch({ marginEnabled: !sub.marginEnabled })}
            onPercent={(value) => onPatch({ marginPercent: value })}
          />
        </GridField>
        <GridField label="Discount" className="@3xl:col-start-6 @3xl:row-start-2">
          <PercentToggle
            enabled={sub.discountEnabled}
            percent={sub.discountPercent}
            max={MAX_DISCOUNT_PERCENT}
            switchLabel={`Enable a discount for ${label}`}
            inputLabel={`Discount percentage for ${label}`}
            onFocus={() => onFieldFocus?.(itemKey, "discount", sub.id)}
            onBlur={() => onFieldBlur?.(itemKey, "discount", sub.id)}
            onToggle={() => {
              const enabled = !sub.discountEnabled;
              onPatch({ discountEnabled: enabled });
              onDiscountCommit?.(itemKey, enabled, sub.discountPercent, sub.id);
            }}
            onPercent={(value) => onPatch({ discountPercent: value })}
          />
        </GridField>
        <GridField label="Profit" className="@3xl:col-start-7 @3xl:row-start-2">
          <GridAmount
            value={signedProfit(currency, profit)}
            emphasis={loss ? "loss" : "muted"}
            startWhenStacked
          />
        </GridField>
        <GridField label="Sells for" captionEnd className="@3xl:col-start-8 @3xl:row-start-2">
          <SellsFor
            currency={currency}
            total={sellTotal}
            unit={sellUnit}
            listTotal={quantityTimes(listUnit, sub.qty)}
            discounted={sub.discountEnabled}
            emphasis="sub"
          />
        </GridField>
      </div>
      <RowErrors errors={rowErrors} span={QUOTE_LINE_WIDE_SPAN} />
      {hasBought ? (
        <div
          data-quote-row-meta=""
          className={`flex flex-wrap items-center gap-x-2 text-caption text-ink-500 ${QUOTE_LINE_WIDE_SPAN}`}
        >
          <BoughtBadge quantityScaled={boughtQuantityScaled} what={label} />
        </div>
      ) : null}
      {sub.bullets.length > 0 ? (
        <DetailLines
            layout={{
              container: "min-w-0 @3xl:col-start-1 @3xl:col-end-10",
              grid: QUOTE_LINE_GRID,
              span: QUOTE_LINE_WIDE_SPAN,
            }}
            selectLine={
              selection === undefined
                ? undefined
                : (bulletIndex) =>
                    rowSelection(
                      subSubRowKey(itemKey, sub.id, bulletIndex),
                      `Select sub-sub-item ${bulletIndex + 1} for ${label}`,
                      selection.bullets[bulletIndex],
                      selection.select
                    )
            }
            lines={sub.bullets}
            focusTick={focusTick}
            placeholder="Sub-sub-item: what this includes"
            ariaLabel={(position) => `Sub-sub-item ${position} for ${label}`}
            onRemove={onRemoveBullet}
            onChange={onBulletChange}
          />
      ) : null}
    </div>
  );
}
