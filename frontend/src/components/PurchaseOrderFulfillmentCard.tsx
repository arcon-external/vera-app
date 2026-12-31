import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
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
  fulfillmentCloseDescription,
  fulfillmentMoneySummary,
  fulfillmentPageBounds,
  fulfillmentPageOutOfRange,
  fulfillmentProgressSummary,
  fulfillmentQueryKey,
  fulfillmentStatusLabel,
  fulfillmentStatusTone,
  fulfillmentTargetMetBanner,
  fulfillmentValiditySummary,
  groupFulfillmentItems,
  compileFulfillmentHighlighter,
  type FulfillmentHighlighter,
  normalizePurchaseOrderFulfillmentPage,
  type PurchaseOrderFulfillmentItem,
  type PurchaseOrderFulfillmentPage,
  type PurchaseOrderFulfillmentQuery,
  type PurchaseOrderFulfillmentQuotation,
} from "../poFulfillment";
import { todayWIB } from "../workspaceSettings";
import { Badge, Button, Card, StatusBanner } from "./ui";
import { Pager } from "./Pager";
import { Select } from "./Select";
import { ListToolbar } from "./search/ListToolbar";
import { SearchEmptyState } from "./search/SearchEmptyState";
import { SearchField } from "./search/SearchField";
import { useSearchShortcut } from "./search/useSearchShortcut";
import { Dialog } from "./Dialog";
import {
  QUOTATION_CLOSE_REASON_MAX,
  closeReasonError,
} from "./QuotationCloseDialog";

export type PurchaseOrderFulfillmentLoader = (
  query: PurchaseOrderFulfillmentQuery
) => Promise<PurchaseOrderFulfillmentPage>;

const defaultLoader: PurchaseOrderFulfillmentLoader = async (query) =>
  normalizePurchaseOrderFulfillmentPage(
    await GetPurchaseOrderFulfillment(query)
  );

export interface PurchaseOrderFulfillmentCardProps {
  currency: string;
  catalogue: readonly CurrencyInfo[] | null;
  active?: boolean;
  mutationEpoch?: number;
  refreshToken?: number;
  load?: PurchaseOrderFulfillmentLoader;
  isAdmin?: boolean;
  onCloseQuotation?: (quotationID: number, reason: string) => Promise<unknown>;
  onReopenQuotation?: (quotationID: number) => Promise<unknown>;
}

interface ReadState {
  queryKey: string;
  freshKey: string;
  page: PurchaseOrderFulfillmentPage | null;
  error: string;
  loading: boolean;
}

const EMPTY_EXPANDED_IDS: ReadonlySet<number> = new Set();

function money(entry: CurrencyInfo | null, minor: number): string {
  return formatFulfillmentMoney(entry, minor);
}

function progressBarTone(status: string): string {
  switch (status) {
    case "all_bought":
      return "bg-success-600";
    case "expired_unclosed":
      return "bg-internal-500";
    case "closed":
      return "bg-ink-300";
    default:
      return "bg-accent-600";
  }
}

function validityTone(status: string): string {
  return status === "expired_unclosed"
    ? "font-medium text-internal-700"
    : "text-ink-600";
}

function HighlightText({
  text,
  highlight,
}: {
  text: string;
  highlight: FulfillmentHighlighter;
}) {
  const segments = highlight(text);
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

const FULFILLMENT_COLUMN_WIDTHS = [
  "5%",
  "13%",
  "6%",
  "6%",
  "6%",
  "6%",
  "14%",
  "14%",
  "16%",
  "14%",
] as const;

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

function SummaryMoneyRow({
  name,
  label,
  value,
  columnClass,
  negative = false,
  showLabelOnDesktop = false,
}: {
  name: string;
  label: string;
  value: string;
  columnClass: string;
  negative?: boolean;
  showLabelOnDesktop?: boolean;
}) {
  return (
    <span
      className={`flex min-w-0 items-baseline justify-between gap-2 border-t border-rule px-3 py-1.5 first:border-t-0 @min-[70rem]:row-span-2 @min-[70rem]:row-start-1 @min-[70rem]:flex-col @min-[70rem]:items-end @min-[70rem]:justify-start @min-[70rem]:gap-0 @min-[70rem]:border-t-0 @min-[70rem]:px-0 @min-[70rem]:py-0 @min-[70rem]:self-center ${columnClass}`}
    >
      <span
        className={`text-caption text-ink-500 ${
          showLabelOnDesktop ? "" : "@min-[70rem]:sr-only"
        }`}
      >
        {label}
      </span>
      <span
        data-fulfillment-summary-money={name}
        className={`tnum tabular-nums whitespace-nowrap text-small font-medium ${
          negative ? "text-danger-700" : "text-ink-950"
        }`}
      >
        {value}
      </span>
    </span>
  );
}

function FulfillmentCloseDialog({
  open,
  isAdmin,
  quotationNumber,
  status,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  isAdmin: boolean;
  quotationNumber: string;
  status: string;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    if (!open) return;
    setReason("");
  }, [open]);
  if (!open || !isAdmin) return null;
  const validation = closeReasonError(reason);
  const length = Array.from(reason.trim()).length;
  return (
    <Dialog
      role="dialog"
      size="lg"
      title="Close this quotation?"
      ariaLabel={`Close quotation ${quotationNumber}`}
      description={fulfillmentCloseDescription(status)}
      dismissible={!pending}
      dismissOnBackdrop
      initialFocusRef={fieldRef}
      onCancel={onCancel}
      actions={
        <>
          <Button
            aria-label="Cancel closing the quotation"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            aria-label="Confirm close quotation"
            busy={pending}
            disabled={validation !== null}
            onClick={() => {
              if (validation !== null || pending) return;
              onConfirm(reason.trim());
            }}
          >
            {pending ? "Closing…" : "Close quotation"}
          </Button>
        </>
      }
    >
      <div className="grid gap-2">
        <label className="grid gap-1.5">
          <span className="text-small font-medium text-ink-700">
            Why is it closing?
          </span>
          <textarea
            ref={fieldRef}
            aria-label="Close reason"
            className="min-h-24 w-full resize-y rounded-md border border-rule bg-white px-3 py-2 text-body text-ink-900 outline-hidden transition placeholder:text-ink-300 hover:border-ink-300 focus:border-accent-400 focus:ring-2 focus:ring-accent-500/20"
            value={reason}
            disabled={pending}
            placeholder="For example: the customer cancelled the remaining quantity"
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <p className="tnum text-right text-caption text-ink-500">
          {length} / {QUOTATION_CLOSE_REASON_MAX} characters
        </p>
        {validation !== null && reason !== "" ? (
          <p role="alert" className="text-small text-danger-600">
            {validation}
          </p>
        ) : null}
        {error !== null ? (
          <p role="alert" className="text-small text-danger-600">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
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
  const isExpired = quotationStatus === "expired_unclosed";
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
      {isExpired ? (
        <QuantityCell
          name="expired-unbought"
          value={formatFulfillmentQuantity(item.expiredUnboughtQuantityScaled)}
        />
      ) : (
        <QuantityCell
          name="unsold"
          value={formatFulfillmentQuantity(item.unsoldQuantityScaled)}
        />
      )}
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
          {isExpired ? (
            <>
              <MoneyLine
                label="Amount"
                name="expired-unbought-amount"
                value={money(entry, item.expiredUnboughtAmountMinor)}
              />
              <MoneyLine
                label="Margin"
                name="expired-unbought-margin"
                value={money(entry, item.expiredUnboughtMarginMinor)}
                negative={item.expiredUnboughtMarginMinor < 0}
              />
            </>
          ) : (
            <>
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
            </>
          )}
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
  const isExpired = quotationStatus === "expired_unclosed";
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
        {isExpired ? (
          <NarrowQuantity
            name="expired-unbought"
            label="Expired unbought"
            value={formatFulfillmentQuantity(item.expiredUnboughtQuantityScaled)}
          />
        ) : (
          <NarrowQuantity
            name="unsold"
            label="Unsold"
            value={formatFulfillmentQuantity(item.unsoldQuantityScaled)}
          />
        )}
        <NarrowQuantity
          name="over-bought"
          label="Extra qty"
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
            {isExpired ? "Expired unbought" : "Unsold value"}
          </p>
          <dl className="mt-1 space-y-1">
            {isExpired ? (
              <>
                <MoneyLine
                  narrow
                  label="Amount"
                  name="expired-unbought-amount"
                  value={money(entry, item.expiredUnboughtAmountMinor)}
                />
                <MoneyLine
                  narrow
                  label="Margin"
                  name="expired-unbought-margin"
                  value={money(entry, item.expiredUnboughtMarginMinor)}
                  negative={item.expiredUnboughtMarginMinor < 0}
                />
              </>
            ) : (
              <>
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
              </>
            )}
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
        No priced items on this quotation.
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

const FULFILLMENT_SUMMARY_TRACKS =
  "@min-[70rem]:grid-cols-[minmax(20rem,2fr)_minmax(10rem,1fr)_7rem_7rem_7rem_1.5rem_9rem] @min-[70rem]:items-center @min-[70rem]:gap-x-4";
const FULFILLMENT_TOGGLE_TRACKS =
  "@min-[70rem]:col-span-6 @min-[70rem]:grid-cols-[minmax(20rem,2fr)_minmax(10rem,1fr)_7rem_7rem_7rem_1.5rem] @min-[70rem]:items-center @min-[70rem]:gap-x-4";
const FULFILLMENT_COLUMN_HEAD =
  "text-micro font-medium uppercase tracking-[0.1em] text-ink-500";

const QuotationBlock = memo(function QuotationBlock({
  quotation,
  entry,
  asOf,
  isAdmin,
  closurePending,
  expanded,
  onToggleQuotation,
  highlight,
  onCloseQuotation,
  onReopenQuotation,
}: {
  quotation: PurchaseOrderFulfillmentQuotation;
  entry: CurrencyInfo | null;
  asOf: string;
  isAdmin: boolean;
  closurePending: boolean;
  expanded: boolean;
  onToggleQuotation?: (quotationId: number) => void;
  highlight: FulfillmentHighlighter;
  onCloseQuotation?: (quotation: PurchaseOrderFulfillmentQuotation) => void;
  onReopenQuotation?: (quotation: PurchaseOrderFulfillmentQuotation) => void;
}) {
  const onToggle = () => onToggleQuotation?.(quotation.quotationId);
  const groups = groupFulfillmentItems(quotation.items);
  const progressSummary = fulfillmentProgressSummary(quotation.items);
  const moneySummary = fulfillmentMoneySummary(quotation.items);
  const validity = fulfillmentValiditySummary(
    quotation.status,
    quotation.validUntil,
    asOf
  );
  const targetMetBanner = fulfillmentTargetMetBanner(
    quotation.status,
    quotation.validUntil,
    asOf
  );
  const isExpired = quotation.status === "expired_unclosed";
  const panelId = `fulfillment-panel-${quotation.quotationId}`;
  const subject = quotation.subject ?? "";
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
      quotation.status === "all_bought" ||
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
                <HighlightText text={quotation.quoteNumber} highlight={highlight} />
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
              <HighlightText text={quotation.customerName} highlight={highlight} />
            </span>
          </span>
          <span
            data-fulfillment-subject=""
            title={subject === "" ? undefined : subject}
            className="col-span-6 min-w-0 truncate text-small text-ink-500 @min-[70rem]:col-span-1 @min-[70rem]:col-start-1 @min-[70rem]:row-start-2"
          >
            <HighlightText text={subject} highlight={highlight} />
          </span>
          <span
            data-fulfillment-target-summary=""
            className="col-span-6 flex min-w-0 flex-col gap-1 @min-[70rem]:col-span-1 @min-[70rem]:col-start-2 @min-[70rem]:row-span-2 @min-[70rem]:row-start-1 @min-[70rem]:self-center"
          >
            <span className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  className="tnum tabular-nums truncate text-caption text-ink-700"
                  title={progressSummary.targetLabel}
                >
                  {progressSummary.targetLabel}
                </span>
                {progressSummary.extraLabel === "" ? null : (
                  <span
                    data-fulfillment-extra-pill=""
                    className="tnum tabular-nums shrink-0 rounded-md border border-success-200 bg-success-50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-success-700"
                  >
                    {progressSummary.extraLabel}
                  </span>
                )}
              </span>
              <span
                data-fulfillment-percent=""
                className="tnum tabular-nums shrink-0 text-caption text-ink-500"
              >
                {progressSummary.progressPercent}%
              </span>
            </span>
            <span
              aria-hidden="true"
              className="block h-1.5 w-full overflow-hidden rounded-full bg-paper-muted"
            >
              <span
                data-fulfillment-progress={`${progressSummary.atTargetItems}/${progressSummary.activeItems}`}
                className={`block h-full rounded-full ${progressBarTone(
                  quotation.status
                )}`}
                style={{ width: `${progressSummary.progressPercent}%` }}
              />
            </span>
            <span
              data-fulfillment-validity={quotation.status}
              title={validity.text}
              className={`block truncate text-caption ${validityTone(
                quotation.status
              )}`}
            >
              {validity.text}
            </span>
          </span>
          <span
            data-fulfillment-summary-totals=""
            className="col-span-6 flex min-w-0 flex-col overflow-hidden rounded-lg border border-rule bg-paper-subtle/30 @min-[70rem]:contents"
          >
            <SummaryMoneyRow
              columnClass="@min-[70rem]:col-start-3"
              name="realized"
              label="Realized"
              value={money(entry, moneySummary.realizedMinor)}
            />
            {isExpired ? (
              <SummaryMoneyRow
                columnClass="@min-[70rem]:col-start-4"
                name="expired-unbought"
                label="Expired unbought"
                value={money(entry, moneySummary.expiredUnboughtMinor)}
                showLabelOnDesktop
              />
            ) : (
              <SummaryMoneyRow
                columnClass="@min-[70rem]:col-start-4"
                name="unsold"
                label="Unsold"
                value={money(entry, moneySummary.unsoldMinor)}
              />
            )}
            <SummaryMoneyRow
              columnClass="@min-[70rem]:col-start-5"
              name="closed-loss"
              label="Closed loss"
              value={formatFulfillmentLoss(entry, moneySummary.closedLossMinor)}
              negative={moneySummary.closedLossMinor !== 0}
            />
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
            className="justify-self-end @min-[70rem]:col-span-1 @min-[70rem]:col-start-7 @min-[70rem]:row-start-1 @min-[70rem]:self-center"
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
              {targetMetBanner === "" ? null : (
                <span
                  data-fulfillment-target-met-banner=""
                  className={`font-medium ${
                    validity.expired ? "text-ink-600" : "text-success-700"
                  }`}
                >
                  {targetMetBanner}
                </span>
              )}
            </div>

      <div className="@min-[70rem]:hidden" data-fulfillment-narrow="">
        <NarrowQuotationItems quotation={quotation} entry={entry} />
      </div>

      <div className="hidden @min-[70rem]:block">
        <table
          data-fulfillment-table=""
          className="w-full table-fixed border-collapse text-left text-body"
        >
          <caption className="sr-only">
            Quoted, bought, {isExpired ? "expired unbought" : "unsold"} and variance figures for quotation{" "}
            {quotation.quoteNumber}
          </caption>
          <FulfillmentColgroup />
          <thead>
            <tr className="border-y border-rule bg-paper-subtle/60">
              <th scope="col" className={TABLE_HEAD_ITEM}>Item</th>
              <th scope="col" className={TABLE_HEAD_CELL}>Description</th>
              <th scope="col" className={TABLE_HEAD_QUANTITY}>Quoted</th>
              <th scope="col" className={TABLE_HEAD_QUANTITY}>Bought</th>
              <th scope="col" className={TABLE_HEAD_QUANTITY}>
                {isExpired ? "Expired unbought" : "Unsold"}
              </th>
              <th scope="col" className={TABLE_HEAD_QUANTITY}>Extra qty</th>
              <th scope="col" className={TABLE_HEAD_CELL}>Realized</th>
              <th scope="col" className={TABLE_HEAD_CELL}>
                {isExpired ? "Expired unbought" : "Unsold value"}
              </th>
              <th scope="col" className={TABLE_HEAD_CELL}>Variance</th>
              <th scope="col" className={TABLE_HEAD_CELL}>Saved POs</th>
            </tr>
          </thead>
          {quotation.items.length === 0 ? (
            <tbody>
              <tr>
                <td colSpan={10} className="px-2 py-3 text-small text-ink-500 @min-[70rem]:px-3">
                  No priced items on this quotation.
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
});

export interface PurchaseOrderFulfillmentCardViewProps {
  page: PurchaseOrderFulfillmentPage | null;
  currency: string;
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
  isAdmin?: boolean;
  closurePendingId?: number | null;
  onCloseQuotation?: (quotation: PurchaseOrderFulfillmentQuotation) => void;
  onReopenQuotation?: (quotation: PurchaseOrderFulfillmentQuotation) => void;
  actionError?: string;
  search?: string;
  pageSize?: number;
  onPageSizeChange?: (size: number) => void;
  onPageChange?: (page: number) => void;
  onClearSearch?: () => void;
  expandedQuotationIds?: ReadonlySet<number>;
  onToggleQuotation?: (quotationId: number) => void;
}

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
  const searchRef = useRef<HTMLInputElement>(null);
  const shortcutHint = useSearchShortcut(searchRef);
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
  const highlight = useMemo(
    () => compileFulfillmentHighlighter(appliedSearch),
    [appliedSearch]
  );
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
        data-fulfillment-toolbar=""
        className="-mx-5 mt-4 border-t border-rule [&>[data-list-toolbar]]:px-5"
      >
        <ListToolbar
          search={
            <SearchField
              label="Search quotations"
              placeholder="Quote, customer, item, PO"
              value={searchDraft}
              onChange={onSearchDraftChange}
              onSubmit={onSearchSubmit}
              onClear={clearSearch}
              busy={loading && (appliedSearch !== "" || searchDraft.trim() !== "")}
              shortcutHint={shortcutHint}
              inputRef={searchRef}
            />
          }
          filters={
            <Select
              ariaLabel="Fulfillment status"
              className="h-10 sm:w-44"
              options={FULFILLMENT_STATUS_OPTIONS}
              value={status}
              onChange={(value) => onStatusChange(String(value))}
            />
          }
          actions={
            busy ? (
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
            ) : null
          }
          status={
            page === null || loading
              ? ""
              : appliedSearch !== ""
                ? `${page.total} ${page.total === 1 ? "quotation matches" : "quotations match"} “${appliedSearch}”`
                : `${page.total} ${page.total === 1 ? "quotation" : "quotations"}`
          }
        />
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
          <div
            className="mt-4 @container"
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
                    className="rounded-sm font-medium text-accent-700 underline decoration-accent-300 underline-offset-2 transition-colors hover:text-accent-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                    onClick={() => goToPage(totalPages)}
                  >
                    Go to page {totalPages}
                  </button>
                </p>
              </div>
            ) : page.quotations.length === 0 ? (
              appliedSearch !== "" ? (
                <div data-fulfillment-empty="search">
                  <SearchEmptyState
                    noun="quotations"
                    query={appliedSearch}
                    onClearSearch={clearSearch}
                    filtersActive={appliedStatus !== "all"}
                    onClearFilters={onClearFilters}
                    density="compact"
                  />
                </div>
              ) : appliedStatus !== "all" ? (
                <div data-fulfillment-empty="status">
                  <SearchEmptyState
                    noun="quotations"
                    query=""
                    filtersActive
                    onClearFilters={onClearFilters}
                    density="compact"
                  />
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
                <div
                  data-fulfillment-column-header=""
                  aria-hidden="true"
                  className={`hidden border-x border-transparent px-4 pb-1.5 @min-[70rem]:grid ${FULFILLMENT_SUMMARY_TRACKS}`}
                >
                  <span className={FULFILLMENT_COLUMN_HEAD}>Quotation</span>
                  <span className={FULFILLMENT_COLUMN_HEAD}>
                    Target &amp; validity
                  </span>
                  <span className={`${FULFILLMENT_COLUMN_HEAD} text-right`}>
                    Realized
                  </span>
                  <span className={`${FULFILLMENT_COLUMN_HEAD} text-right`}>
                    Unsold / expired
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
                      asOf={
                        page.asOf.trim() === "" ? todayWIB() : page.asOf
                      }
                      isAdmin={isAdmin}
                      closurePending={
                        closurePendingId === quotation.quotationId
                      }
                      expanded={expandedQuotationIds.has(quotation.quotationId)}
                      onToggleQuotation={onToggleQuotation}
                      highlight={highlight}
                      onCloseQuotation={onCloseQuotation}
                      onReopenQuotation={onReopenQuotation}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="mt-4">
            <Pager
              ariaLabel="Fulfillment pages"
              noun={{ one: "quotation", other: "quotations" }}
              page={pagerPage}
              pageSize={pageSize}
              total={page.total}
              pageSizeOptions={FULFILLMENT_PAGE_SIZE_OPTIONS.map((option) => option.value)}
              busy={loading}
              onPageChange={goToPage}
              onPageSizeChange={(size) => onPageSizeChange?.(size)}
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
        setClosureTarget(null);
      } catch (caught) {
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
      <FulfillmentCloseDialog
        open={closureTarget !== null}
        isAdmin={isAdmin}
        quotationNumber={closureTarget?.quoteNumber ?? ""}
        status={closureTarget?.status ?? "open"}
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
