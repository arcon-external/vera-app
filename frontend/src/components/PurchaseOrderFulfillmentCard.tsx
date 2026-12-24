import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { GetPurchaseOrderFulfillment } from "@backend/backend/Quotation";
import { errorMessage } from "../errors";
import type { CurrencyInfo } from "../format";
import { formatReceivedDate } from "../poList";
import {
  FULFILLMENT_DEFAULT_PAGE_SIZE,
  FULFILLMENT_PAGE_SIZE_OPTIONS,
  FULFILLMENT_STATUS_OPTIONS,
  formatFulfillmentLoss,
  formatFulfillmentMoney,
  formatFulfillmentQuantity,
  fulfillmentLeafSummary,
  fulfillmentMoneySummary,
  fulfillmentPageBounds,
  fulfillmentPageNumbers,
  fulfillmentPageOutOfRange,
  fulfillmentQueryKey,
  fulfillmentRangeLabel,
  fulfillmentStatusLabel,
  fulfillmentStatusTone,
  groupFulfillmentItems,
  highlightFulfillmentText,
  normalizePurchaseOrderFulfillmentPage,
  type PurchaseOrderFulfillmentItem,
  type PurchaseOrderFulfillmentPage,
  type PurchaseOrderFulfillmentQuery,
  type PurchaseOrderFulfillmentQuotation,
} from "../poFulfillment";
import { Badge, Button, Card, StatusBanner, fieldClass } from "./ui";
import { Select } from "./Select";
import { QuotationCloseDialog } from "./QuotationCloseDialog";

/**
 * Issue #657 phase B: the Fulfillment drill-down card.
 *
 * It is its own paginated read, deliberately not part of the #629 report
 * snapshot: the Reports page can show Actual, Pipeline and Variance without
 * paying for a drill-down nobody opened, and the card can page without
 * re-reading the report. The server owns the status derivation and every
 * figure; this card renders them and never computes a cost.
 *
 * There is no date filter, and the copy says so: bought state spans revisions
 * and time, so a date range would answer half the question.
 */

export type PurchaseOrderFulfillmentLoader = (
  query: PurchaseOrderFulfillmentQuery
) => Promise<PurchaseOrderFulfillmentPage>;

const defaultLoader: PurchaseOrderFulfillmentLoader = async (query) =>
  normalizePurchaseOrderFulfillmentPage(
    await GetPurchaseOrderFulfillment(query)
  );

export interface PurchaseOrderFulfillmentCardProps {
  /** The report's selected currency; the drill-down is one partition. */
  currency: string;
  /** Null until the catalogue answers; a missing code renders "-". */
  catalogue: readonly CurrencyInfo[] | null;
  /** False while the Reports page is mounted but hidden. */
  active?: boolean;
  /** Bumped by App after a PO save/correction/delete or a quotation close/reopen. */
  mutationEpoch?: number;
  /** Bumped by the Reports page's own Refresh control. */
  refreshToken?: number;
  /** Injected by tests; the live page uses the Wails binding. */
  load?: PurchaseOrderFulfillmentLoader;
  /**
   * #648: closing and reopening are admin decisions made from the report
   * workspace. The handlers are App's existing close/reopen bindings; a
   * successful call bumps the mutation epoch, which re-reads this card.
   */
  isAdmin?: boolean;
  onCloseQuotation?: (quotationID: number, reason: string) => Promise<unknown>;
  onReopenQuotation?: (quotationID: number) => Promise<unknown>;
}

interface ReadState {
  /** The query this state belongs to (page included). */
  queryKey: string;
  /** The freshness generation (mutation, refresh, retry, currency). */
  freshKey: string;
  page: PurchaseOrderFulfillmentPage | null;
  error: string;
  loading: boolean;
}

const EMPTY_EXPANDED_IDS: ReadonlySet<number> = new Set();

function money(entry: CurrencyInfo | null, minor: number): string {
  return formatFulfillmentMoney(entry, minor);
}

function HighlightText({
  text,
  search,
}: {
  text: string;
  search: string;
}) {
  const segments = highlightFulfillmentText(text, search);
  return (
    <>
      {segments.map((segment, index) =>
        segment.highlighted ? (
          <mark
            key={index}
            className="rounded-sm bg-accent-100 px-0.5 text-accent-900"
          >
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        )
      )}
    </>
  );
}

function PaginationRow({
  position,
  total,
  pageSize,
  displayPage,
  pagerPage,
  totalPages,
  loading,
  busy,
  onPage,
  onPrevious,
  onNext,
}: {
  position: "top" | "bottom";
  total: number;
  pageSize: number;
  displayPage: number;
  pagerPage: number;
  totalPages: number;
  loading: boolean;
  busy: boolean;
  onPage: (page: number) => void;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const tokens = fulfillmentPageNumbers(pagerPage, totalPages);
  return (
    <div
      data-fulfillment-pager={position}
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="tnum tabular-nums text-caption text-ink-500" data-fulfillment-count="">
          {fulfillmentRangeLabel(total, pageSize, displayPage)}
        </p>
        {busy && position === "top" ? (
          <span
            role="status"
            data-fulfillment-busy=""
            className="inline-flex items-center gap-1.5 text-caption text-ink-500"
          >
            <span
              aria-hidden="true"
              className="inline-block size-3 animate-spin rounded-full border-2 border-rule-strong border-t-accent-500 motion-reduce:animate-none"
            />
            Updating…
          </span>
        ) : null}
      </div>
      <nav
        aria-label={
          position === "top"
            ? "Fulfillment pagination"
            : "Fulfillment pagination bottom"
        }
        className="flex flex-wrap items-center gap-1"
      >
        <Button
          size="xs"
          variant="secondary"
          aria-label="Previous fulfillment page"
          disabled={pagerPage <= 1 || loading}
          onClick={onPrevious}
        >
          Prev
        </Button>
        {tokens.map((token, index) =>
          token === "ellipsis" ? (
            <span
              key={`ellipsis-${index}`}
              aria-hidden="true"
              className="px-1 text-caption text-ink-400"
            >
              …
            </span>
          ) : (
            <button
              key={token}
              type="button"
              aria-label={`Page ${token}`}
              aria-current={token === pagerPage ? "page" : undefined}
              disabled={loading}
              onClick={() => onPage(token)}
              className={`inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-lg px-2 text-small font-medium transition-colors duration-150 ease-out-quart focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/50 disabled:cursor-not-allowed disabled:opacity-45 ${
                token === pagerPage
                  ? "bg-accent-700 text-white"
                  : "border border-rule-strong bg-white text-ink-700 hover:border-ink-300 hover:text-ink-900"
              }`}
            >
              {token}
            </button>
          )
        )}
        <Button
          size="xs"
          variant="secondary"
          aria-label="Next fulfillment page"
          disabled={pagerPage >= totalPages || loading}
          onClick={onNext}
        >
          Next
        </Button>
      </nav>
    </div>
  );
}

// The table's one column model. Every quotation renders this exact colgroup, so
// an open quotation and a closed one have identical boundaries: a reader can
// scan down the screen without the columns shifting. Widths are percentages of
// the card's content width, and `table-fixed` makes the browser honour them
// instead of growing a column to fit one long value.
const FULFILLMENT_COLUMN_WIDTHS = [
  "5%", // item
  "13%", // description
  "6%", // quoted
  "6%", // bought
  "6%", // unsold
  "6%", // over-bought
  "14%", // realized (label + figure on one line at xl)
  "14%", // unsold value
  "16%", // variance
  "14%", // saved POs
] as const;

// The table starts at md, where ten fixed columns are tight, and gets its normal
// reading size at xl. The quantity headers are one short word each, so they stay
// a step smaller at every width to fit their 6% columns.
const TABLE_HEAD_CELL =
  "px-2 py-2.5 text-left text-micro font-medium uppercase tracking-[0.1em] text-ink-500 @min-[70rem]:px-3";
const TABLE_HEAD_ITEM =
  "px-1 py-2.5 text-left text-micro font-medium uppercase tracking-[0.1em] text-ink-500 @min-[70rem]:px-2";
const TABLE_HEAD_QUANTITY =
  "px-1 py-2.5 text-right text-[9px] font-medium uppercase tracking-[0.06em] text-ink-500 @min-[70rem]:px-2 @min-[70rem]:text-micro";
const TABLE_BODY_CELL = "px-2 py-2.5 @min-[70rem]:px-3";
const TABLE_ITEM_CELL = "px-1 py-2.5 @min-[70rem]:px-2";
const TABLE_QUANTITY_CELL =
  "tnum tabular-nums whitespace-nowrap px-1 py-2.5 text-right text-small text-ink-900 @min-[70rem]:px-2";

function FulfillmentColgroup() {
  return (
    <colgroup>
      {FULFILLMENT_COLUMN_WIDTHS.map((width, index) => (
        <col key={index} style={{ width }} />
      ))}
    </colgroup>
  );
}

function MoneyLine({
  label,
  name,
  value,
  negative = false,
  narrow = false,
}: {
  label: string;
  name: string;
  value: string;
  negative?: boolean;
  narrow?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0 @min-[70rem]:flex-row @min-[70rem]:items-baseline @min-[70rem]:justify-between @min-[70rem]:gap-2">
      <dt className="whitespace-nowrap text-[10px] text-ink-500 @min-[70rem]:text-caption">{label}</dt>
      <dd
        data-fulfillment-money={narrow ? undefined : name}
        data-fulfillment-narrow-money={narrow ? name : undefined}
        className={`tnum tabular-nums whitespace-nowrap text-small font-medium ${
          negative ? "text-danger-700" : "text-ink-950"
        } @min-[70rem]:text-right`}
      >
        {value}
      </dd>
    </div>
  );
}

function QuantityCell({
  name,
  value,
}: {
  name: string;
  value: string;
}) {
  return (
    <td data-fulfillment-quantity={name} className={TABLE_QUANTITY_CELL}>
      {value}
    </td>
  );
}

function varianceParts(
  item: PurchaseOrderFulfillmentItem,
  quotationStatus: string
): { quantityExtra: boolean; showClosedLoss: boolean; hasVariance: boolean } {
  const quantityExtra =
    item.overBoughtQuantityScaled > 0 ||
    item.quantityExtraIncomeAmountMinor !== 0 ||
    item.quantityExtraIncomeMarginMinor !== 0;
  const showClosedLoss =
    quotationStatus === "closed" ||
    item.closedLossAmountMinor !== 0 ||
    item.closedLossMarginMinor !== 0;
  return {
    quantityExtra,
    showClosedLoss,
    hasVariance:
      quantityExtra ||
      item.priceExtraIncomeMinor !== 0 ||
      item.priceLossMinor !== 0 ||
      showClosedLoss,
  };
}

function VarianceLines({
  item,
  quotationStatus,
  entry,
  narrow = false,
}: {
  item: PurchaseOrderFulfillmentItem;
  quotationStatus: string;
  entry: CurrencyInfo | null;
  narrow?: boolean;
}) {
  const { quantityExtra, showClosedLoss, hasVariance } = varianceParts(
    item,
    quotationStatus
  );
  if (!hasVariance) {
    return <span className="text-small text-ink-500">—</span>;
  }
  return (
    <dl className="space-y-1">
      {quantityExtra ? (
        <>
          <MoneyLine
            narrow={narrow}
            label="Qty extra"
            name="quantity-extra-amount"
            value={money(entry, item.quantityExtraIncomeAmountMinor)}
          />
          <MoneyLine
            narrow={narrow}
            label="Qty margin"
            name="quantity-extra-margin"
            value={money(entry, item.quantityExtraIncomeMarginMinor)}
            negative={item.quantityExtraIncomeMarginMinor < 0}
          />
        </>
      ) : null}
      {item.priceExtraIncomeMinor !== 0 ? (
        <MoneyLine
          narrow={narrow}
          label="Price extra"
          name="price-extra-income"
          value={money(entry, item.priceExtraIncomeMinor)}
        />
      ) : null}
      {item.priceLossMinor !== 0 ? (
        <MoneyLine
          narrow={narrow}
          label="Price loss"
          name="price-loss"
          value={formatFulfillmentLoss(entry, item.priceLossMinor)}
          negative
        />
      ) : null}
      {showClosedLoss ? (
        <>
          <MoneyLine
            narrow={narrow}
            label="Closed loss"
            name="closed-loss-amount"
            value={formatFulfillmentLoss(entry, item.closedLossAmountMinor)}
            negative={item.closedLossAmountMinor !== 0}
          />
          <MoneyLine
            narrow={narrow}
            label="Closed margin"
            name="closed-loss-margin"
            value={formatFulfillmentLoss(entry, item.closedLossMarginMinor)}
            negative={item.closedLossMarginMinor !== 0}
          />
        </>
      ) : null}
    </dl>
  );
}

function ContributionList({
  item,
  narrow = false,
}: {
  item: PurchaseOrderFulfillmentItem;
  narrow?: boolean;
}) {
  if (item.purchaseOrders.length === 0) {
    return <span className="text-small text-ink-500">None saved</span>;
  }
  return (
    <ul className="space-y-1">
      {item.purchaseOrders.map((contribution) => (
        <li
          key={`${contribution.id}-${contribution.poNumber}`}
          data-fulfillment-contribution={narrow ? undefined : contribution.poNumber}
          data-fulfillment-narrow-contribution={
            narrow ? contribution.poNumber : undefined
          }
          className="break-words text-small text-ink-700"
        >
          <span className="block font-medium text-ink-950">
            {contribution.poNumber}
          </span>
          <span className="mt-0.5 block text-caption text-ink-500">
            <span className="tnum">
              {formatFulfillmentQuantity(contribution.allocatedQuantityScaled)}
            </span>{" "}
            · {formatReceivedDate(contribution.receivedDate)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ItemRow({
  item,
  quotationStatus,
  entry,
}: {
  item: PurchaseOrderFulfillmentItem;
  quotationStatus: string;
  entry: CurrencyInfo | null;
}) {
  return (
    <tr
      data-fulfillment-item={item.label}
      data-fulfillment-group={item.groupTitle === "" ? undefined : item.groupTitle}
      className="border-t border-rule align-top"
    >
      <td className={`${TABLE_ITEM_CELL} text-small font-medium text-ink-950`}>
        {item.label}
      </td>
      <td className={`${TABLE_BODY_CELL} break-words text-small text-ink-700`}>
        {item.description}
        {item.removed ? (
          <span
            data-fulfillment-removed=""
            className="ml-2 whitespace-nowrap text-[10px] font-medium text-danger-700"
          >
            Removed
          </span>
        ) : null}
      </td>
      <QuantityCell
        name="quoted"
        value={formatFulfillmentQuantity(item.quotedQuantityScaled)}
      />
      <QuantityCell
        name="bought"
        value={formatFulfillmentQuantity(item.boughtQuantityScaled)}
      />
      <QuantityCell
        name="unsold"
        value={formatFulfillmentQuantity(item.unsoldQuantityScaled)}
      />
      <QuantityCell
        name="over-bought"
        value={formatFulfillmentQuantity(item.overBoughtQuantityScaled)}
      />
      <td className={TABLE_BODY_CELL}>
        <dl className="space-y-1">
          <MoneyLine
            label="Amount"
            name="realized-amount"
            value={money(entry, item.realizedAmountMinor)}
          />
          <MoneyLine
            label="Margin"
            name="realized-margin"
            value={money(entry, item.realizedMarginMinor)}
            negative={item.realizedMarginMinor < 0}
          />
        </dl>
      </td>
      <td className={TABLE_BODY_CELL}>
        <dl className="space-y-1">
          <MoneyLine
            label="Amount"
            name="unsold-amount"
            value={money(entry, item.unsoldAmountMinor)}
          />
          <MoneyLine
            label="Margin"
            name="unsold-margin"
            value={money(entry, item.unsoldMarginMinor)}
            negative={item.unsoldMarginMinor < 0}
          />
        </dl>
      </td>
      <td className={TABLE_BODY_CELL}>
        <VarianceLines
          item={item}
          quotationStatus={quotationStatus}
          entry={entry}
        />
      </td>
      <td className={TABLE_BODY_CELL}>
        <ContributionList item={item} />
      </td>
    </tr>
  );
}

function NarrowQuantity({
  name,
  label,
  value,
}: {
  name: string;
  label: string;
  value: string;
}) {
  return (
    <div>
      <dt className="text-[10px] font-medium uppercase leading-tight tracking-normal text-ink-500">
        {label}
      </dt>
      <dd
        data-fulfillment-narrow-quantity={name}
        className="tnum tabular-nums mt-0.5 text-small font-medium text-ink-950"
      >
        {value}
      </dd>
    </div>
  );
}

function NarrowItem({
  item,
  quotationStatus,
  entry,
}: {
  item: PurchaseOrderFulfillmentItem;
  quotationStatus: string;
  entry: CurrencyInfo | null;
}) {
  return (
    <div
      data-fulfillment-narrow-item={item.label}
      data-fulfillment-narrow-group={
        item.groupTitle === "" ? undefined : item.groupTitle
      }
      className="border-t border-rule px-3 py-3 first:border-t-0"
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-small font-semibold text-ink-950">
          {item.label}
        </span>
        {item.removed ? (
          <span
            data-fulfillment-narrow-removed=""
            className="text-[10px] font-medium text-danger-700"
          >
            Removed
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-small leading-relaxed text-ink-700">
        {item.description}
      </p>

      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NarrowQuantity
          name="quoted"
          label="Quoted"
          value={formatFulfillmentQuantity(item.quotedQuantityScaled)}
        />
        <NarrowQuantity
          name="bought"
          label="Bought"
          value={formatFulfillmentQuantity(item.boughtQuantityScaled)}
        />
        <NarrowQuantity
          name="unsold"
          label="Unsold"
          value={formatFulfillmentQuantity(item.unsoldQuantityScaled)}
        />
        <NarrowQuantity
          name="over-bought"
          label="Over-bought"
          value={formatFulfillmentQuantity(item.overBoughtQuantityScaled)}
        />
      </dl>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-normal text-ink-500">
            Realized
          </p>
          <dl className="mt-1 space-y-1">
            <MoneyLine
              narrow
              label="Amount"
              name="realized-amount"
              value={money(entry, item.realizedAmountMinor)}
            />
            <MoneyLine
              narrow
              label="Margin"
              name="realized-margin"
              value={money(entry, item.realizedMarginMinor)}
              negative={item.realizedMarginMinor < 0}
            />
          </dl>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-normal text-ink-500">
            Unsold value
          </p>
          <dl className="mt-1 space-y-1">
            <MoneyLine
              narrow
              label="Amount"
              name="unsold-amount"
              value={money(entry, item.unsoldAmountMinor)}
            />
            <MoneyLine
              narrow
              label="Margin"
              name="unsold-margin"
              value={money(entry, item.unsoldMarginMinor)}
              negative={item.unsoldMarginMinor < 0}
            />
          </dl>
        </div>
      </div>

      <div className="mt-3">
        <p className="text-[10px] font-semibold uppercase tracking-normal text-ink-500">
          Variance
        </p>
        <div className="mt-1">
          <VarianceLines
            narrow
            item={item}
            quotationStatus={quotationStatus}
            entry={entry}
          />
        </div>
      </div>

      <div className="mt-3">
        <p className="text-[10px] font-semibold uppercase tracking-normal text-ink-500">
          Saved POs
        </p>
        <div className="mt-1">
          <ContributionList narrow item={item} />
        </div>
      </div>
    </div>
  );
}

function NarrowQuotationItems({
  quotation,
  entry,
}: {
  quotation: PurchaseOrderFulfillmentQuotation;
  entry: CurrencyInfo | null;
}) {
  const groups = groupFulfillmentItems(quotation.items);
  if (quotation.items.length === 0) {
    return (
      <p className="px-3 py-3 text-small text-ink-500">
        No priced leaves on this quotation.
      </p>
    );
  }
  return (
    <>
      {groups.map((group) => (
        <div key={`${group.title}-${group.items[0]?.label ?? ""}`}>
          {group.title === "" ? null : (
            <div
              data-fulfillment-narrow-group-title={group.title}
              className="border-t border-rule bg-paper-subtle/30 px-3 py-1.5 text-caption font-semibold uppercase tracking-[0.08em] text-ink-600"
            >
              {group.title}
            </div>
          )}
          {group.items.map((item) => (
            <NarrowItem
              key={item.label}
              item={item}
              quotationStatus={quotation.status}
              entry={entry}
            />
          ))}
        </div>
      ))}
    </>
  );
}

// rc4 (#726 round 2): the collapsed quotation row is one column grid shared by
// every row, and the expanded detail table switches on the same container
// query. Identity (quote + status, customer, subject) is the flexible column
// takes two thirds of the slack (min 20rem) and the progress bar the other third (min 10rem); the rest are sized to content:
// (caption "3 of 5 fully bought" + percent), realized/unsold/closed loss 7rem
// each (fits "−Rp999.999.999"), chevron 1.5rem and the always-present 9rem
// action column, so a row without Close/Reopen never shifts.
//
// Breakpoint arithmetic: fixed tracks 10+21+1.5+9 = 41.5rem plus six gap-x-4
// gaps (6rem) = 47.5rem. The header sits inside the article border and px-4
// (2.1rem), so identity = container - 49.6rem. At 70rem identity is 20.4rem
// (326px); a 1258px viewport (container 72rem) gives ~22rem and 1280 ~24rem.
// Below 70rem the same markup stays the compact card.
const FULFILLMENT_SUMMARY_TRACKS =
  "@min-[70rem]:grid-cols-[minmax(20rem,2fr)_minmax(10rem,1fr)_7rem_7rem_7rem_1.5rem_9rem] @min-[70rem]:items-center @min-[70rem]:gap-x-4";
const FULFILLMENT_TOGGLE_TRACKS =
  "@min-[70rem]:col-span-6 @min-[70rem]:grid-cols-[minmax(20rem,2fr)_minmax(10rem,1fr)_7rem_7rem_7rem_1.5rem] @min-[70rem]:items-center @min-[70rem]:gap-x-4";
const FULFILLMENT_COLUMN_HEAD =
  "text-micro font-medium uppercase tracking-[0.1em] text-ink-500";

function QuotationBlock({
  quotation,
  entry,
  isAdmin,
  closurePending,
  expanded,
  onToggle,
  search,
  onCloseQuotation,
  onReopenQuotation,
}: {
  quotation: PurchaseOrderFulfillmentQuotation;
  entry: CurrencyInfo | null;
  isAdmin: boolean;
  closurePending: boolean;
  expanded: boolean;
  onToggle: () => void;
  search: string;
  onCloseQuotation?: (quotation: PurchaseOrderFulfillmentQuotation) => void;
  onReopenQuotation?: (quotation: PurchaseOrderFulfillmentQuotation) => void;
}) {
  const groups = groupFulfillmentItems(quotation.items);
  const leafSummary = fulfillmentLeafSummary(quotation.items);
  const moneySummary = fulfillmentMoneySummary(quotation.items);
  const progress =
    leafSummary.leaves === 0
      ? 0
      : Math.round((leafSummary.fullyBought / leafSummary.leaves) * 100);
  const panelId = `fulfillment-panel-${quotation.quotationId}`;
  const subject = quotation.subject ?? "";
  // #648: open and expired rows can be closed; a closed row can be reopened.
  // An all-bought row has nothing to close, and staff never see either action.
  let closureButton: ReactNode = null;
  if (
    isAdmin &&
    quotation.status === "closed" &&
    onReopenQuotation !== undefined
  ) {
    closureButton = (
      <Button
        size="xs"
        variant="secondary"
        aria-label={`Reopen quotation ${quotation.quoteNumber}`}
        disabled={closurePending}
        onClick={() => onReopenQuotation(quotation)}
      >
        Reopen quotation
      </Button>
    );
  } else if (
    isAdmin &&
    (quotation.status === "open" ||
      quotation.status === "expired_unclosed") &&
    onCloseQuotation !== undefined
  ) {
    closureButton = (
      <Button
        size="xs"
        variant="secondary"
        aria-label={`Close quotation ${quotation.quoteNumber}`}
        disabled={closurePending}
        onClick={() => onCloseQuotation(quotation)}
      >
        Close quotation
      </Button>
    );
  }
  return (
    <article
      data-fulfillment-quotation={quotation.quoteNumber}
      data-fulfillment-expanded={expanded ? "true" : "false"}
      className="overflow-hidden rounded-lg border border-rule bg-white"
    >
      <header
        data-fulfillment-row-header=""
        className={`grid grid-cols-1 gap-y-2 px-4 py-3 ${FULFILLMENT_SUMMARY_TRACKS}`}
      >
        <button
          type="button"
          data-fulfillment-toggle={quotation.quoteNumber}
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={onToggle}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onToggle();
            }
          }}
          className={`grid min-w-0 grid-cols-6 items-start gap-x-3 gap-y-2 rounded-lg text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 @min-[70rem]:col-start-1 @min-[70rem]:row-start-1 @min-[70rem]:gap-y-0 ${FULFILLMENT_TOGGLE_TRACKS}`}
        >
          <span className="col-span-5 col-start-1 row-start-1 min-w-0 @min-[70rem]:col-span-1 @min-[70rem]:col-start-1 @min-[70rem]:row-start-1">
            <span className="flex min-w-0 items-center gap-2">
              <span className="tnum tabular-nums truncate text-body font-semibold text-ink-950">
                <HighlightText text={quotation.quoteNumber} search={search} />
              </span>
              <span
                data-fulfillment-status={quotation.status}
                className="shrink-0"
              >
                <Badge tone={fulfillmentStatusTone(quotation.status)}>
                  {fulfillmentStatusLabel(quotation.status)}
                </Badge>
              </span>
            </span>
            <span
              className="mt-0.5 block truncate text-small text-ink-600"
              title={quotation.customerName}
            >
              <HighlightText text={quotation.customerName} search={search} />
            </span>
          </span>
          <span
            data-fulfillment-subject=""
            title={subject === "" ? undefined : subject}
            className="col-span-6 min-w-0 truncate text-small text-ink-500 @min-[70rem]:col-span-1 @min-[70rem]:col-start-1 @min-[70rem]:row-start-2"
          >
            <HighlightText text={subject} search={search} />
          </span>
          <span
            data-fulfillment-leaf-summary=""
            className="col-span-6 flex min-w-0 flex-col gap-1 @min-[70rem]:col-span-1 @min-[70rem]:col-start-2 @min-[70rem]:row-span-2 @min-[70rem]:row-start-1 @min-[70rem]:self-center"
          >
            <span className="flex items-baseline justify-between gap-2 text-caption text-ink-600">
              <span
                className="tnum tabular-nums truncate"
                title={`${leafSummary.fullyBought} of ${leafSummary.leaves} leaves fully bought`}
              >
                {leafSummary.fullyBought} of {leafSummary.leaves} fully bought
              </span>
              <span
                data-fulfillment-percent=""
                className="tnum tabular-nums shrink-0 text-ink-500"
              >
                {progress}%
              </span>
            </span>
            <span
              aria-hidden="true"
              className="block h-1.5 w-full overflow-hidden rounded-full bg-paper-muted"
            >
              <span
                data-fulfillment-progress={`${leafSummary.fullyBought}/${leafSummary.leaves}`}
                className="block h-full rounded-full bg-success-500"
                style={{ width: `${progress}%` }}
              />
            </span>
          </span>
          <span data-fulfillment-summary-totals="" className="contents">
            <span className="col-span-2 flex min-w-0 flex-col items-end @min-[70rem]:col-span-1 @min-[70rem]:col-start-3 @min-[70rem]:row-span-2 @min-[70rem]:row-start-1 @min-[70rem]:self-center">
              <span className="text-caption text-ink-500 @min-[70rem]:sr-only">
                Realized
              </span>
              <span
                data-fulfillment-summary-money="realized"
                className="tnum tabular-nums whitespace-nowrap text-small font-medium text-ink-950"
              >
                {money(entry, moneySummary.realizedMinor)}
              </span>
            </span>
            <span className="col-span-2 flex min-w-0 flex-col items-end @min-[70rem]:col-span-1 @min-[70rem]:col-start-4 @min-[70rem]:row-span-2 @min-[70rem]:row-start-1 @min-[70rem]:self-center">
              <span className="text-caption text-ink-500 @min-[70rem]:sr-only">
                Unsold
              </span>
              <span
                data-fulfillment-summary-money="unsold"
                className="tnum tabular-nums whitespace-nowrap text-small font-medium text-ink-950"
              >
                {money(entry, moneySummary.unsoldMinor)}
              </span>
            </span>
            <span className="col-span-2 flex min-w-0 flex-col items-end @min-[70rem]:col-span-1 @min-[70rem]:col-start-5 @min-[70rem]:row-span-2 @min-[70rem]:row-start-1 @min-[70rem]:self-center">
              <span className="text-caption text-ink-500 @min-[70rem]:sr-only">
                Closed loss
              </span>
              <span
                data-fulfillment-summary-money="closed-loss"
                className={`tnum tabular-nums whitespace-nowrap text-small font-medium ${
                  moneySummary.closedLossMinor !== 0
                    ? "text-danger-700"
                    : "text-ink-950"
                }`}
              >
                {formatFulfillmentLoss(entry, moneySummary.closedLossMinor)}
              </span>
            </span>
          </span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={`col-start-6 row-start-1 shrink-0 justify-self-end self-center text-ink-400 transition-transform duration-150 ease-out-quart @min-[70rem]:col-span-1 @min-[70rem]:row-span-2 @min-[70rem]:justify-self-center ${
              expanded ? "rotate-180" : ""
            }`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        {closureButton === null ? null : (
          <span
            data-fulfillment-closure-action={quotation.status}
            className="justify-self-end @min-[70rem]:col-span-1 @min-[70rem]:col-start-7 @min-[70rem]:row-start-1"
          >
            {closureButton}
          </span>
        )}
      </header>

      <div
        id={panelId}
        hidden={!expanded}
        data-fulfillment-panel={quotation.quoteNumber}
      >
        {expanded ? (
          <>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-rule bg-paper-subtle/30 px-4 py-2 text-caption text-ink-500">
              <span>
                Revision{" "}
                <span className="tnum tabular-nums font-medium text-ink-700">
                  {quotation.latestRevision}
                </span>
              </span>
              <span>
                Issued{" "}
                <span className="tnum tabular-nums font-medium text-ink-700">
                  {quotation.issuedAt}
                </span>
              </span>
              <span>
                Valid until{" "}
                <span className="tnum tabular-nums font-medium text-ink-700">
                  {quotation.validUntil}
                </span>
              </span>
            </div>

      {/*
        Below the grid breakpoint (70rem container): a stacked block per item. The numbers never scroll
        horizontally; they sit in a quantity grid (two columns at phone width,
        four from sm), a two-column value grid and full-width variance and
        contribution lists.
      */}
      <div className="@min-[70rem]:hidden" data-fulfillment-narrow="">
        <NarrowQuotationItems quotation={quotation} entry={entry} />
      </div>

      {/*
        From the grid breakpoint: one fixed table. Both quotation tables share
        FULFILLMENT_COLUMN_WIDTHS, so their bodies line up across the screen.
      */}
      <div className="hidden @min-[70rem]:block">
        <table
          data-fulfillment-table=""
          className="w-full table-fixed border-collapse text-left text-body"
        >
          <caption className="sr-only">
            Quoted, bought, unsold and variance figures for quotation{" "}
            {quotation.quoteNumber}
          </caption>
          <FulfillmentColgroup />
          <thead>
            <tr className="border-y border-rule bg-paper-subtle/60">
              <th scope="col" className={TABLE_HEAD_ITEM}>Item</th>
              <th scope="col" className={TABLE_HEAD_CELL}>Description</th>
              <th scope="col" className={TABLE_HEAD_QUANTITY}>Quoted</th>
              <th scope="col" className={TABLE_HEAD_QUANTITY}>Bought</th>
              <th scope="col" className={TABLE_HEAD_QUANTITY}>Unsold</th>
              <th scope="col" className={TABLE_HEAD_QUANTITY}>Over</th>
              <th scope="col" className={TABLE_HEAD_CELL}>Realized</th>
              <th scope="col" className={TABLE_HEAD_CELL}>Unsold value</th>
              <th scope="col" className={TABLE_HEAD_CELL}>Variance</th>
              <th scope="col" className={TABLE_HEAD_CELL}>Saved POs</th>
            </tr>
          </thead>
          {quotation.items.length === 0 ? (
            <tbody>
              <tr>
                <td colSpan={10} className="px-2 py-3 text-small text-ink-500 @min-[70rem]:px-3">
                  No priced leaves on this quotation.
                </td>
              </tr>
            </tbody>
          ) : (
            groups.map((group) => (
              <tbody key={`${group.title}-${group.items[0]?.label ?? ""}`}>
                {group.title === "" ? null : (
                  <tr data-fulfillment-group-title={group.title}>
                    <th
                      scope="colgroup"
                      colSpan={10}
                      className="bg-paper-subtle/40 px-2 py-1.5 text-left text-micro font-medium uppercase tracking-[0.1em] text-ink-500 @min-[70rem]:px-3"
                    >
                      {group.title}
                    </th>
                  </tr>
                )}
                {group.items.map((item) => (
                  <ItemRow
                    key={item.label}
                    item={item}
                    quotationStatus={quotation.status}
                    entry={entry}
                  />
                ))}
              </tbody>
            ))
          )}
        </table>
      </div>

      <section
        data-fulfillment-extras=""
        className="border-t border-rule px-4 py-3"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-micro font-medium uppercase tracking-[0.1em] text-ink-500">
            Extra expenses
          </h4>
          <p className="text-caption text-ink-500">
            Listed separately; never counted in the quantities above.
          </p>
        </div>
        {quotation.extraExpenses.length === 0 ? (
          <p className="mt-1.5 text-small text-ink-500">
            No extra expense lines on saved purchase orders.
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {quotation.extraExpenses.map((extra) => (
              <li
                key={`${extra.purchaseOrderId}-${extra.lineNumber}`}
                data-fulfillment-extra={`${extra.poNumber}:${extra.lineNumber}`}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-small text-ink-700"
              >
                <span className="min-w-0">
                  <span className="font-medium text-ink-950">
                    {extra.description}
                  </span>
                  {extra.groupTitle === "" ? null : (
                    <span className="ml-2 text-caption text-ink-500">
                      {extra.groupTitle}
                    </span>
                  )}
                  <span className="ml-2 text-caption text-ink-500">
                    {extra.poNumber} line {extra.lineNumber}
                  </span>
                </span>
                <span className="tnum tabular-nums whitespace-nowrap">
                  {formatFulfillmentQuantity(extra.quantityScaled)} {extra.uom} ·{" "}
                  {money(entry, extra.amountMinor)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
          </>
        ) : null}
      </div>
    </article>
  );
}

export interface PurchaseOrderFulfillmentCardViewProps {
  /** The already-loaded page; null while loading or after a failure. */
  page: PurchaseOrderFulfillmentPage | null;
  /** The report's selected currency, used until the page echoes its own. */
  currency: string;
  /** Null until the catalogue answers; a missing code renders "-". */
  catalogue: readonly CurrencyInfo[] | null;
  status: string;
  searchDraft: string;
  pageNumber: number;
  loading: boolean;
  error: string;
  onStatusChange: (status: string) => void;
  onSearchDraftChange: (value: string) => void;
  onSearchSubmit: () => void;
  onClearFilters: () => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
  onRetry: () => void;
  /** #648: admin-only closure actions, passed through from App. */
  isAdmin?: boolean;
  closurePendingId?: number | null;
  onCloseQuotation?: (quotation: PurchaseOrderFulfillmentQuotation) => void;
  onReopenQuotation?: (quotation: PurchaseOrderFulfillmentQuotation) => void;
  actionError?: string;
  /** The committed search text; defaults to the page echo or draft. */
  search?: string;
  /** The UI's explicit page size (10/25/50). Defaults to the page echo. */
  pageSize?: number;
  onPageSizeChange?: (size: number) => void;
  /** Navigate directly to a page number (pager and page-past-end clamp). */
  onPageChange?: (page: number) => void;
  /** Clear the search input and applied search in one action. */
  onClearSearch?: () => void;
  /** Quotations currently expanded; collapsed by default. */
  expandedQuotationIds?: ReadonlySet<number>;
  onToggleQuotation?: (quotationId: number) => void;
}

/**
 * The presentational fulfillment card. The container owns the loader, the
 * freshness epoch and the request state; this view owns the screen. The split
 * exists so the snapshot harness can render a settled page with
 * renderToString, which runs no effects: without it, every snapshot would show
 * only the loading shell.
 */
export function PurchaseOrderFulfillmentCardView({
  page,
  currency,
  catalogue,
  status,
  searchDraft,
  pageNumber,
  loading,
  error,
  onStatusChange,
  onSearchDraftChange,
  onSearchSubmit,
  onClearFilters,
  onPreviousPage,
  onNextPage,
  onRetry,
  isAdmin = false,
  closurePendingId = null,
  onCloseQuotation,
  onReopenQuotation,
  actionError = "",
  search,
  pageSize: pageSizeProp,
  onPageSizeChange,
  onPageChange,
  onClearSearch,
  expandedQuotationIds = EMPTY_EXPANDED_IDS,
  onToggleQuotation,
}: PurchaseOrderFulfillmentCardViewProps) {
  const searchInputId = useId();
  const displayCurrency = page?.filter.currency ?? currency;
  const entry =
    catalogue?.find((item) => item.code === displayCurrency) ?? null;
  const pageSize =
    pageSizeProp ??
    page?.pageSize ??
    page?.filter.pageSize ??
    FULFILLMENT_DEFAULT_PAGE_SIZE;
  const displayPage = page?.page ?? page?.filter.page ?? pageNumber;
  const computedBounds = fulfillmentPageBounds(
    page?.total ?? 0,
    pageSize,
    displayPage
  );
  const totalPages =
    page === null
      ? 1
      : Math.max(
          1,
          Number.isFinite(page.totalPages) && page.totalPages > 0
            ? Math.trunc(page.totalPages)
            : computedBounds.totalPages
        );
  const outOfRange =
    page !== null &&
    fulfillmentPageOutOfRange(page.total, totalPages, displayPage);
  const pagerPage = Math.min(Math.max(1, displayPage), totalPages);
  const bounds = {
    page: pagerPage,
    totalPages,
    hasPrevious: pagerPage > 1,
    hasNext: pagerPage < totalPages,
  };
  const appliedSearch = page?.filter.search ?? search ?? searchDraft.trim();
  const appliedStatus = page?.filter.status ?? status;
  const busy = loading && page !== null;
  const clearSearch =
    onClearSearch ??
    (() => {
      onSearchDraftChange("");
      onSearchSubmit();
    });
  const goToPage = (target: number) => {
    if (onPageChange !== undefined) {
      onPageChange(target);
      return;
    }
    if (target < bounds.page) onPreviousPage();
    else if (target > bounds.page) onNextPage();
  };
  const previousPage = () => {
    if (onPageChange !== undefined) onPageChange(bounds.page - 1);
    else onPreviousPage();
  };
  const nextPage = () => {
    if (onPageChange !== undefined) onPageChange(bounds.page + 1);
    else onNextPage();
  };

  return (
    <Card
      data-purchase-order-fulfillment=""
      className="min-w-0 p-5"
      aria-labelledby="fulfillment-heading"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="fulfillment-heading"
            className="text-title font-semibold text-ink-950"
          >
            Fulfillment
          </h2>
          <p
            className="mt-1 text-small text-ink-500"
            title="No date filter: bought state spans revisions and time, so a date range would answer half the question."
          >
            What each quotation asked for, what saved POs bought, and what is
            left.
          </p>
        </div>
      </header>

      <div
        className="mt-4 flex flex-wrap items-end gap-x-2 gap-y-3"
        data-fulfillment-toolbar=""
      >
        <label className="grid w-full gap-1.5 sm:w-44">
          <span className="text-small font-medium text-ink-700">Status</span>
          <Select
            ariaLabel="Fulfillment status"
            options={FULFILLMENT_STATUS_OPTIONS}
            value={status}
            onChange={(value) => onStatusChange(String(value))}
          />
        </label>
        <form
          className="grid min-w-0 flex-1 basis-64 gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            onSearchSubmit();
          }}
        >
          <label
            className="text-small font-medium text-ink-700"
            htmlFor={searchInputId}
          >
            Search
          </label>
          <div className="relative">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-400"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
            </span>
            <input
              id={searchInputId}
              aria-label="Search quotations"
              className={`${fieldClass} pl-9 pr-9`}
              maxLength={200}
              placeholder="Search quote, customer, subject, item or PO number"
              type="search"
              value={searchDraft}
              onChange={(event) => onSearchDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  onSearchSubmit();
                }
              }}
            />
            {searchDraft === "" ? null : (
              <button
                type="button"
                aria-label="Clear search field"
                className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center rounded-r-md text-ink-400 transition-colors hover:text-ink-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                onClick={clearSearch}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        </form>
        <label className="grid w-full gap-1.5 sm:w-36">
          <span className="text-small font-medium text-ink-700">
            Rows per page
          </span>
          <Select
            ariaLabel="Fulfillment page size"
            options={FULFILLMENT_PAGE_SIZE_OPTIONS}
            value={pageSize}
            onChange={(value) => onPageSizeChange?.(Number(value))}
          />
        </label>
      </div>

      {actionError === "" ? null : (
        <div className="mt-4" data-fulfillment-action-error="">
          <StatusBanner tone="danger">{actionError}</StatusBanner>
        </div>
      )}

      {error !== "" ? (
        <div
          className="mt-4 flex flex-wrap items-center justify-between gap-3"
          data-fulfillment-error=""
        >
          <StatusBanner tone="danger">{error}</StatusBanner>
          <Button aria-label="Retry fulfillment" onClick={onRetry}>
            Retry
          </Button>
        </div>
      ) : page === null ? (
        loading ? (
          <p role="status" className="mt-4 text-small text-ink-500">
            Loading fulfillment…
          </p>
        ) : null
      ) : (
        <>
          <div className="mt-4">
            <PaginationRow
              position="top"
              total={page.total}
              pageSize={pageSize}
              displayPage={displayPage}
              pagerPage={pagerPage}
              totalPages={totalPages}
              loading={loading}
              busy={busy}
              onPage={goToPage}
              onPrevious={previousPage}
              onNext={nextPage}
            />
          </div>
          <div
            className="mt-3 @container"
            data-fulfillment-rows=""
            aria-busy={busy ? "true" : "false"}
          >
            {outOfRange ? (
              <div
                data-fulfillment-empty="page-out-of-range"
                className="rounded-lg border border-dashed border-rule-strong px-4 py-6"
              >
                <p className="text-small font-medium text-ink-700">
                  Page {displayPage} is past the last page —{" "}
                  <button
                    type="button"
                    aria-label={`Go to page ${totalPages}`}
                    className="cursor-pointer rounded-sm font-medium text-accent-700 underline decoration-accent-300 underline-offset-2 transition-colors hover:text-accent-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                    onClick={() => goToPage(totalPages)}
                  >
                    Go to page {totalPages}
                  </button>
                </p>
              </div>
            ) : page.quotations.length === 0 ? (
              appliedSearch !== "" ? (
                <div
                  data-fulfillment-empty="search"
                  className="rounded-lg border border-dashed border-rule-strong px-4 py-6"
                >
                  <p className="text-small font-medium text-ink-700">
                    No quotations match &quot;{appliedSearch}&quot;
                  </p>
                  <p className="mt-1 text-small text-ink-500">
                    No date filter applies: every saved purchase-order buy for
                    the selected currency is considered, across revisions.
                  </p>
                  <Button
                    aria-label="Clear search"
                    className="mt-3"
                    onClick={clearSearch}
                  >
                    Clear search
                  </Button>
                </div>
              ) : appliedStatus !== "all" ? (
                <div
                  data-fulfillment-empty="status"
                  className="rounded-lg border border-dashed border-rule-strong px-4 py-6"
                >
                  <p className="text-small font-medium text-ink-700">
                    No quotations in this status
                  </p>
                  <p className="mt-1 text-small text-ink-500">
                    No date filter applies: every saved purchase-order buy for
                    the selected currency is considered, across revisions.
                  </p>
                  <Button className="mt-3" onClick={onClearFilters}>
                    Show all statuses
                  </Button>
                </div>
              ) : (
                <div
                  data-fulfillment-empty="all"
                  className="rounded-lg border border-dashed border-rule-strong px-4 py-6"
                >
                  <p className="text-small font-medium text-ink-700">
                    No quotations to show
                  </p>
                  <p className="mt-1 text-small text-ink-500">
                    No date filter applies: every saved purchase-order buy for
                    the selected currency is considered, across revisions.
                  </p>
                </div>
              )
            ) : (
              <>
                {/* The shared column header replaces the per-row money
                    captions at the grid breakpoint (those become sr-only).
                    It is aria-hidden because every row keeps its own
                    accessible labels, and it never sticks. */}
                <div
                  data-fulfillment-column-header=""
                  aria-hidden="true"
                  className={`hidden border-x border-transparent px-4 pb-1.5 @min-[70rem]:grid ${FULFILLMENT_SUMMARY_TRACKS}`}
                >
                  <span className={FULFILLMENT_COLUMN_HEAD}>Quotation</span>
                  <span className={FULFILLMENT_COLUMN_HEAD}>Fulfillment</span>
                  <span className={`${FULFILLMENT_COLUMN_HEAD} text-right`}>
                    Realized
                  </span>
                  <span className={`${FULFILLMENT_COLUMN_HEAD} text-right`}>
                    Unsold
                  </span>
                  <span className={`${FULFILLMENT_COLUMN_HEAD} text-right`}>
                    Closed loss
                  </span>
                  <span />
                  <span />
                </div>
                <div className="mt-2 space-y-3">
                  {page.quotations.map((quotation) => (
                    <QuotationBlock
                      key={quotation.quotationId}
                      quotation={quotation}
                      entry={entry}
                      isAdmin={isAdmin}
                      closurePending={
                        closurePendingId === quotation.quotationId
                      }
                      expanded={expandedQuotationIds.has(quotation.quotationId)}
                      onToggle={() => onToggleQuotation?.(quotation.quotationId)}
                      search={appliedSearch}
                      onCloseQuotation={onCloseQuotation}
                      onReopenQuotation={onReopenQuotation}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="mt-3">
            <PaginationRow
              position="bottom"
              total={page.total}
              pageSize={pageSize}
              displayPage={displayPage}
              pagerPage={pagerPage}
              totalPages={totalPages}
              loading={loading}
              busy={false}
              onPage={goToPage}
              onPrevious={previousPage}
              onNext={nextPage}
            />
          </div>
          <p className="mt-3 text-caption text-ink-500">
            As of {page.asOf}. Aggregate titles are presentation only: they add
            no row and no quantity of their own.
          </p>
        </>
      )}
    </Card>
  );
}

/**
 * The live card: one paginated read and nothing else. Every mutation or filter
 * change advances the read key, which hides the old page on the first render
 * after the change; the view then shows either the new page, the error or the
 * empty state.
 */
export function PurchaseOrderFulfillmentCard({
  currency,
  catalogue,
  active = true,
  mutationEpoch = 0,
  refreshToken = 0,
  load = defaultLoader,
  isAdmin = false,
  onCloseQuotation,
  onReopenQuotation,
}: PurchaseOrderFulfillmentCardProps) {
  const [status, setStatus] = useState("all");
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState(FULFILLMENT_DEFAULT_PAGE_SIZE);
  const [retry, setRetry] = useState(0);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<number>>(
    () => new Set()
  );
  // #648: the close dialog's target and request state live here, so the view
  // stays presentational and a refusal can keep the dialog and the reason.
  const [closureTarget, setClosureTarget] =
    useState<PurchaseOrderFulfillmentQuotation | null>(null);
  const [closurePending, setClosurePending] = useState(false);
  const [closureError, setClosureError] = useState<string | null>(null);
  const [reopenPendingId, setReopenPendingId] = useState<number | null>(null);
  const [closureActionError, setClosureActionError] = useState("");
  const [read, setRead] = useState<ReadState>({
    queryKey: "",
    freshKey: "",
    page: null,
    error: "",
    loading: true,
  });

  const query = useMemo<PurchaseOrderFulfillmentQuery>(
    () => ({
      currency,
      status,
      search,
      page: pageNumber,
      pageSize,
    }),
    [currency, pageNumber, pageSize, search, status]
  );
  const queryKey = fulfillmentQueryKey(query);
  // Freshness covers the mutation epoch, the explicit Refresh control, retry
  // and the currency: a stale figure must never survive any of those. Query
  // changes (page/filter/size) keep the previous rows visible with a busy
  // indicator until the new page arrives.
  const freshKey = `${currency}|${mutationEpoch}|${refreshToken}|${retry}`;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setRead((previous) => {
      const keep =
        previous.freshKey === freshKey &&
        previous.page !== null &&
        previous.error === "";
      return {
        queryKey,
        freshKey,
        page: keep ? previous.page : null,
        error: "",
        loading: true,
      };
    });
    void (async () => {
      try {
        const loaded = await load(query);
        if (cancelled) return;
        setRead({
          queryKey,
          freshKey,
          page: loaded,
          error: "",
          loading: false,
        });
        const echoedPage = loaded.page ?? loaded.filter?.page;
        const echoedSize = loaded.pageSize ?? loaded.filter?.pageSize;
        if (
          typeof echoedPage === "number" &&
          Number.isFinite(echoedPage) &&
          echoedPage !== query.page
        ) {
          setPageNumber(echoedPage);
        }
        if (
          typeof echoedSize === "number" &&
          Number.isFinite(echoedSize) &&
          echoedSize > 0 &&
          echoedSize !== query.pageSize
        ) {
          setPageSize(echoedSize);
        }
      } catch (caught) {
        if (cancelled) return;
        setRead({
          queryKey,
          freshKey,
          page: null,
          error: errorMessage(
            caught,
            "The fulfillment drill-down could not be read."
          ),
          loading: false,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, freshKey, load, query, queryKey]);

  // 300ms debounce; Enter submits immediately through submitSearch, which
  // changes `search` and makes this effect clear the pending timer.
  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === search) return;
    const timer = setTimeout(() => {
      setSearch(trimmed);
      setPageNumber(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, searchDraft]);

  const submitSearch = useCallback(() => {
    const trimmed = searchDraft.trim();
    setSearch(trimmed);
    setPageNumber(1);
  }, [searchDraft]);

  const clearSearch = useCallback(() => {
    setSearchDraft("");
    setSearch("");
    setPageNumber(1);
  }, []);

  const changeStatus = useCallback((next: string) => {
    setStatus(next);
    setPageNumber(1);
  }, []);

  const changePageSize = useCallback((size: number) => {
    setPageSize(size);
    setPageNumber(1);
  }, []);

  const changePage = useCallback((next: number) => {
    setPageNumber(Math.max(1, Math.trunc(next)));
  }, []);

  const clearFilters = useCallback(() => {
    setStatus("all");
    setSearch("");
    setSearchDraft("");
    setPageNumber(1);
  }, []);

  const toggleQuotation = useCallback((quotationId: number) => {
    setExpandedIds((previous) => {
      const next = new Set(previous);
      if (next.has(quotationId)) next.delete(quotationId);
      else next.add(quotationId);
      return next;
    });
  }, []);

  const requestClose = useCallback(
    (quotation: PurchaseOrderFulfillmentQuotation) => {
      setClosureError(null);
      setClosureActionError("");
      setClosureTarget(quotation);
    },
    []
  );

  const cancelClose = useCallback(() => {
    if (closurePending) return;
    setClosureTarget(null);
    setClosureError(null);
  }, [closurePending]);

  const confirmClose = useCallback(
    async (reason: string) => {
      if (closureTarget === null || onCloseQuotation === undefined) return;
      setClosurePending(true);
      setClosureError(null);
      try {
        await onCloseQuotation(closureTarget.quotationId, reason);
        // App's close binding bumps the mutation epoch, which re-reads this
        // card; closing the dialog here is all this component owns.
        setClosureTarget(null);
      } catch (caught) {
        // No optimistic close: the dialog and the typed reason stay on screen
        // with the server's own refusal.
        setClosureError(
          errorMessage(caught, "The quotation could not be closed.")
        );
      } finally {
        setClosurePending(false);
      }
    },
    [closureTarget, onCloseQuotation]
  );

  const requestReopen = useCallback(
    async (quotation: PurchaseOrderFulfillmentQuotation) => {
      if (onReopenQuotation === undefined) return;
      setClosureActionError("");
      setReopenPendingId(quotation.quotationId);
      try {
        await onReopenQuotation(quotation.quotationId);
      } catch (caught) {
        setClosureActionError(
          errorMessage(caught, "The quotation could not be reopened.")
        );
      } finally {
        setReopenPendingId(null);
      }
    },
    [onReopenQuotation]
  );

  const current = read.queryKey === queryKey && read.freshKey === freshKey;
  const keepPage =
    read.freshKey === freshKey && read.page !== null && read.error === "";
  const loading = !current || read.loading;
  const page = current ? read.page : keepPage ? read.page : null;
  const error = current && !read.loading ? read.error : "";
  const bounds = fulfillmentPageBounds(
    page?.total ?? 0,
    page?.pageSize ?? pageSize,
    pageNumber
  );

  return (
    <>
      <PurchaseOrderFulfillmentCardView
        page={page}
        currency={currency}
        catalogue={catalogue}
        status={status}
        searchDraft={searchDraft}
        search={search}
        pageNumber={pageNumber}
        pageSize={pageSize}
        loading={loading}
        error={error}
        onStatusChange={changeStatus}
        onSearchDraftChange={setSearchDraft}
        onSearchSubmit={submitSearch}
        onClearSearch={clearSearch}
        onClearFilters={clearFilters}
        onPageSizeChange={changePageSize}
        onPageChange={changePage}
        onPreviousPage={() => changePage(Math.max(1, bounds.page - 1))}
        onNextPage={() => changePage(bounds.page + 1)}
        onRetry={() => setRetry((current) => current + 1)}
        expandedQuotationIds={expandedIds}
        onToggleQuotation={toggleQuotation}
        isAdmin={isAdmin}
        closurePendingId={
          closurePending
            ? (closureTarget?.quotationId ?? null)
            : reopenPendingId
        }
        onCloseQuotation={
          onCloseQuotation === undefined ? undefined : requestClose
        }
        onReopenQuotation={
          onReopenQuotation === undefined ? undefined : (quotation) => {
            void requestReopen(quotation);
          }
        }
        actionError={closureActionError}
      />
      <QuotationCloseDialog
        open={closureTarget !== null}
        isAdmin={isAdmin}
        quotationNumber={closureTarget?.quoteNumber ?? ""}
        pending={closurePending}
        error={closureError}
        onCancel={cancelClose}
        onConfirm={(reason) => {
          void confirmClose(reason);
        }}
      />
    </>
  );
}
