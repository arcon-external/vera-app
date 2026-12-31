import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  GetPOSourceOccupancy,
  GetQuotationRevision,
} from "@backend/backend/Quotation";
import { GetCurrencyCatalogue } from "@backend/backend/AdminAPI";
import type { ArchivedQuotation } from "../archive";
import { resolveCurrencyEntry } from "../archive";
import { errorMessage } from "../errors";
import {
  decorateMoney,
  formatMoney,
  type CurrencyInfo,
} from "../format";

const IDR_ENTRY: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

function signedMoney(currency: CurrencyInfo, value: number): string {
  const text = formatMoney(currency, Math.abs(value));
  return `${value < 0 ? "−" : "+"}${text}`;
}

function taxDetailLabel(quotation: ArchivedQuotation): string {
  if (quotation.ServiceCategory === "Construction") {
    return "Construction 1,75% PPh23";
  }
  if (quotation.ServiceCategory === "NonConstruction") {
    return "Non-construction 2% PPh23";
  }
  return quotation.TaxCategory || quotation.TaxZone;
}
import { useToast } from "../toast";
import { copyQuotationToClipboard } from "../quotationClipboard";
import { NoteCard } from "./NoteCard";
import { QuotationCloseDialog } from "./QuotationCloseDialog";
import { Select } from "./Select";
import { Badge, Button, Card, SectionHeading } from "./ui";

function padRevision(revision: number): string {
  return String(revision).padStart(2, "0");
}

export interface QuotationClosureStatus {
  closed: boolean;
  closedAt: string | null;
  closedByName: string;
  closedReason: string;
  expiredUnclosed: boolean;
}

const OPEN_CLOSURE: QuotationClosureStatus = {
  closed: false,
  closedAt: null,
  closedByName: "",
  closedReason: "",
  expiredUnclosed: false,
};

export function QuotationCopyButton({
  quotation,
  disabled,
  onCopy,
}: {
  quotation: ArchivedQuotation;
  disabled: boolean;
  onCopy: (quotation: ArchivedQuotation) => void;
}) {
  return (
    <Button variant="secondary" disabled={disabled} onClick={() => onCopy(quotation)}>
      Copy to clipboard
    </Button>
  );
}

export interface QuotationDetailPurchaseOrder {
  id: number;
  state: "draft" | "saved";
}

interface QuotationDetailPageProps {
  quotationID: number;
  revision: number;
  onBack: () => void;
  onEdit: (quotation: ArchivedQuotation) => void;
  onCreatePurchaseOrder: (quotationID: number, revision: number) => Promise<void>;
  onOpenPurchaseOrder: (purchaseOrderID: number) => void;
  currency?: CurrencyInfo;
  isAdmin?: boolean;
  onCloseQuotation?: (quotationID: number, reason: string) => Promise<ArchivedQuotation>;
  onReopenQuotation?: (quotationID: number) => Promise<ArchivedQuotation>;
}

export interface QuotationDetailHeaderProps {
  quotation: ArchivedQuotation;
  activeRevision: number;
  revisionOptions: { value: number; label: string }[];
  onRevisionChange: (revision: number) => void;
  onBack: () => void;
  onEdit: () => void;
  purchaseOrder: QuotationDetailPurchaseOrder | null;
  purchaseOrderPending: boolean;
  purchaseOrderAllBought: boolean;
  onCreatePurchaseOrder: () => void;
  onOpenPurchaseOrder: (purchaseOrderID: number) => void;
  revisionSwitching?: boolean;
  onCopy?: (quotation: ArchivedQuotation) => void;
  closure?: QuotationClosureStatus;
  isAdmin?: boolean;
  closurePending?: boolean;
  onCloseQuotation?: () => void;
  onReopenQuotation?: () => void;
}

export function QuotationDetailHeader({
  quotation,
  activeRevision,
  revisionOptions,
  onRevisionChange,
  onBack,
  onEdit,
  purchaseOrder,
  purchaseOrderPending,
  purchaseOrderAllBought,
  onCreatePurchaseOrder,
  onOpenPurchaseOrder,
  revisionSwitching = false,
  onCopy,
  closure = OPEN_CLOSURE,
  isAdmin = false,
  closurePending = false,
  onCloseQuotation,
  onReopenQuotation,
}: QuotationDetailHeaderProps) {
  return (
    <header>
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 py-1.5 text-small text-ink-500 transition-colors duration-150 hover:bg-paper-muted hover:text-ink-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
      >
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M10 3.5L5.5 8 10 12.5" />
        </svg>
        Archive
      </button>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1
            id="quotation-detail-heading"
            className="tnum text-display font-semibold text-ink-950"
          >
            {quotation.QuoteNumber}
          </h1>
          {revisionOptions.length > 1 ? (
            <div className="w-[220px]">
              <Select
                value={activeRevision}
                options={revisionOptions}
                ariaLabel="Quotation revision"
                onChange={(next) => onRevisionChange(Number(next))}
              />
            </div>
          ) : (
            <Badge tone="accent">
              <span className="tnum">
                Revision {padRevision(quotation.RevisionNumber)}
              </span>
            </Badge>
          )}
          {closure.closed ? (
            <Badge tone="danger">Closed</Badge>
          ) : closure.expiredUnclosed ? (
            <Badge tone="danger">Expired (unclosed)</Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {closure.closed ? (
            <Button
              variant="secondary"
              aria-label="Closed — reopen to order"
              disabled
            >
              Closed — reopen to order
            </Button>
          ) : purchaseOrderAllBought ? (
            <Button
              variant="secondary"
              aria-label="All bought — revise the quotation"
              disabled
            >
              All bought — revise the quotation
            </Button>
          ) : (
            <Button
              variant="secondary"
              aria-label="Create PO from this Quotation"
              disabled={purchaseOrderPending || revisionSwitching}
              onClick={onCreatePurchaseOrder}
            >
              Create PO from this Quotation
            </Button>
          )}
          {purchaseOrder !== null ? (
            <Button
              variant="secondary"
              aria-label={purchaseOrder.state === "saved" ? "View PO" : "Open PO draft"}
              onClick={() => onOpenPurchaseOrder(purchaseOrder.id)}
            >
              {purchaseOrder.state === "saved" ? "View PO" : "Open PO draft"}
            </Button>
          ) : null}
          {isAdmin && closure.closed && onReopenQuotation !== undefined ? (
            <Button
              variant="secondary"
              aria-label="Reopen quotation"
              disabled={closurePending}
              onClick={onReopenQuotation}
            >
              Reopen quotation
            </Button>
          ) : null}
          {isAdmin && !closure.closed && onCloseQuotation !== undefined ? (
            <Button
              variant="secondary"
              aria-label="Close quotation"
              disabled={closurePending}
              onClick={onCloseQuotation}
            >
              Close quotation
            </Button>
          ) : null}
          {onCopy ? (
            <QuotationCopyButton
              quotation={quotation}
              disabled={revisionSwitching}
              onCopy={onCopy}
            />
          ) : null}
          <Button variant="primary" onClick={onEdit}>
            Edit revision {padRevision(quotation.RevisionNumber)}
          </Button>
        </div>
      </div>
      <p className="mt-2 max-w-3xl text-body text-ink-500">
        {quotation.CustomerName}: {quotation.Subject}
      </p>
      {closure.closed ? (
        <p className="mt-2 max-w-3xl text-small text-ink-500">
          Closed
          {closure.closedByName !== "" ? ` by ${closure.closedByName}` : ""}
          {closure.closedAt !== null
            ? ` on ${closure.closedAt.slice(0, 10)}`
            : ""}
          {closure.closedReason !== "" ? ` — ${closure.closedReason}` : ""}.
        </p>
      ) : null}
    </header>
  );
}

export function QuotationDetailPage({
  quotationID,
  revision,
  onBack,
  onEdit,
  onCreatePurchaseOrder,
  onOpenPurchaseOrder,
  currency = IDR_ENTRY,
  isAdmin = false,
  onCloseQuotation,
  onReopenQuotation,
}: QuotationDetailPageProps) {
  const [quotation, setQuotation] = useState<ArchivedQuotation | null>(null);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState(false);
  const [activeRevision, setActiveRevision] = useState(revision);
  const loadedRevision = useRef<number | null>(null);
  const [purchaseOrder, setPurchaseOrder] =
    useState<QuotationDetailPurchaseOrder | null>(null);
  const [purchaseOrderAllBought, setPurchaseOrderAllBought] = useState(false);
  const [purchaseOrderPending, setPurchaseOrderPending] = useState(true);
  const [creatingPurchaseOrder, setCreatingPurchaseOrder] = useState(false);
  const [closeDialogOpen, setCloseDialogOpen] = useState(false);
  const [closurePending, setClosurePending] = useState(false);
  const [closureError, setClosureError] = useState<string | null>(null);
  const { pushToast } = useToast();
  const [catalogue, setCatalogue] = useState<CurrencyInfo[] | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const entries = (await GetCurrencyCatalogue()) as CurrencyInfo[];
        if (active) setCatalogue(entries);
      } catch {
        if (active) setCatalogue(null);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const readPurchaseOrder = useCallback(
    async (
      id: number
    ): Promise<{
      purchaseOrder: QuotationDetailPurchaseOrder | null;
      allBought: boolean;
      closed: boolean;
    }> => {
      const occupancy = await GetPOSourceOccupancy(id);
      const active = occupancy.ActivePO;
      return {
        purchaseOrder:
          active === null || active === undefined
            ? null
            : {
                id: active.ID,
                state: active.State === "saved" ? "saved" : "draft",
              },
        allBought: occupancy.AllBought,
        closed: occupancy.Closed,
      };
    },
    []
  );

  useEffect(() => {
    let active = true;
    setPurchaseOrder(null);
    setPurchaseOrderPending(true);
    void readPurchaseOrder(quotationID)
      .then((found) => {
        if (!active) return;
        setPurchaseOrder(found.purchaseOrder);
        setPurchaseOrderAllBought(found.allBought);
      })
      .catch(() => {
        if (active) {
          setPurchaseOrder(null);
          setPurchaseOrderAllBought(false);
        }
      })
      .finally(() => {
        if (active) setPurchaseOrderPending(false);
      });
    return () => {
      active = false;
    };
  }, [quotationID, readPurchaseOrder]);

  useEffect(() => {
    setActiveRevision(revision);
    setQuotation(null);
    loadedRevision.current = null;
  }, [revision, quotationID]);

  useEffect(() => {
    let active = true;
    if (quotation === null) {
      setLoading(true);
    } else {
      setSwitching(true);
    }
    void GetQuotationRevision(quotationID, activeRevision)
      .then((result) => {
        if (active) {
          loadedRevision.current = result.RevisionNumber;
          setQuotation(result as ArchivedQuotation);
        }
      })
      .catch(() => {
        pushToast(
          "error",
          "We couldn't load this quotation. Return to the archive and try again."
        );
        const fallback = loadedRevision.current;
        if (active && fallback !== null && fallback !== activeRevision) {
          setActiveRevision(fallback);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setSwitching(false);
        }
      });
    return () => {
      active = false;
    };
  }, [quotationID, activeRevision, pushToast]);

  const revisionOptions = useMemo(() => {
    const revisions = quotation?.AvailableRevisions ?? [activeRevision];
    return revisions.map((value, index) => ({
      value,
      label:
        index === 0
          ? `Revision ${padRevision(value)} (latest)`
          : `Revision ${padRevision(value)}`,
    }));
  }, [quotation?.AvailableRevisions, activeRevision]);

  const entry = resolveCurrencyEntry(catalogue, quotation?.Currency, currency);

  const revisionAligned =
    quotation !== null && quotation.RevisionNumber === activeRevision;

  const handleCreatePurchaseOrder = useCallback(async () => {
    if (quotation === null || quotation.RevisionNumber !== activeRevision) return;
    if (creatingPurchaseOrder) return;
    if (quotation.Closed) return;
    setCreatingPurchaseOrder(true);
    try {
      await onCreatePurchaseOrder(quotation.ID, quotation.RevisionNumber);
    } catch (error) {
      let found: {
        purchaseOrder: QuotationDetailPurchaseOrder | null;
        allBought: boolean;
        closed: boolean;
      } | null = null;
      try {
        found = await readPurchaseOrder(quotation.ID);
      } catch {
        found = null;
      }
      if (found !== null) {
        setPurchaseOrder(found.purchaseOrder);
        setPurchaseOrderAllBought(found.allBought);
        pushToast(
          "error",
          found.closed
            ? "This quotation is closed. Reopen it before ordering."
            : found.allBought
              ? "Every quoted item is bought. Revise the quotation to order more."
              : errorMessage(error, "The purchase order could not be created.")
        );
      } else {
        pushToast(
          "error",
          errorMessage(error, "The purchase order could not be created.")
        );
      }
    } finally {
      setCreatingPurchaseOrder(false);
    }
  }, [
    quotation,
    activeRevision,
    creatingPurchaseOrder,
    onCreatePurchaseOrder,
    readPurchaseOrder,
    pushToast,
  ]);

  const applyClosure = useCallback((updated: ArchivedQuotation) => {
    setQuotation((current) =>
      current === null
        ? current
        : {
            ...current,
            Closed: updated.Closed,
            ClosedAt: updated.ClosedAt,
            ClosedByName: updated.ClosedByName,
            ClosedReason: updated.ClosedReason,
            ValidUntil: updated.ValidUntil,
            ExpiredUnclosed: updated.ExpiredUnclosed,
          }
    );
  }, []);

  const handleCloseQuotation = useCallback(
    async (reason: string) => {
      if (quotation === null || onCloseQuotation === undefined) return;
      setClosurePending(true);
      setClosureError(null);
      try {
        const updated = await onCloseQuotation(quotation.ID, reason);
        applyClosure(updated);
        setCloseDialogOpen(false);
        pushToast(
          "success",
          "Quotation closed. Its unbought remainder is Closed Loss."
        );
      } catch (error) {
        setClosureError(
          errorMessage(error, "The quotation could not be closed.")
        );
      } finally {
        setClosurePending(false);
      }
    },
    [quotation, onCloseQuotation, applyClosure, pushToast]
  );

  const handleReopenQuotation = useCallback(async () => {
    if (quotation === null || onReopenQuotation === undefined) return;
    setClosurePending(true);
    try {
      const updated = await onReopenQuotation(quotation.ID);
      applyClosure(updated);
      pushToast(
        "success",
        "Quotation reopened. Its unbought remainder is Unsold again."
      );
    } catch (error) {
      pushToast(
        "error",
        errorMessage(error, "The quotation could not be reopened.")
      );
    } finally {
      setClosurePending(false);
    }
  }, [quotation, onReopenQuotation, applyClosure, pushToast]);

  if (loading) {
    return (
      <div className="space-y-4" aria-label="Loading quotation">
        <div className="h-8 w-64 animate-pulse rounded-md bg-paper-muted" />
        <div className="h-72 animate-pulse rounded-xl bg-paper-muted" />
      </div>
    );
  }

  if (!quotation) {
    return (
      <Card className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <p className="text-body text-danger-700">Quotation not found.</p>
        <Button onClick={onBack}>Return to archive</Button>
      </Card>
    );
  }

  const closure: QuotationClosureStatus = {
    closed: quotation.Closed,
    closedAt: quotation.ClosedAt ?? null,
    closedByName: quotation.ClosedByName,
    closedReason: quotation.ClosedReason,
    expiredUnclosed: quotation.ExpiredUnclosed,
  };

  return (
    <section
      aria-labelledby="quotation-detail-heading"
      aria-busy={switching}
      className={`space-y-6 transition-opacity duration-200 ease-out-quart ${
        switching ? "opacity-60" : "opacity-100"
      }`}
    >
      <QuotationDetailHeader
        quotation={quotation}
        activeRevision={activeRevision}
        revisionOptions={revisionOptions}
        onRevisionChange={(next) => setActiveRevision(Number(next))}
        onBack={onBack}
        onEdit={() => onEdit(quotation)}
        purchaseOrder={purchaseOrder}
        purchaseOrderPending={purchaseOrderPending}
        purchaseOrderAllBought={purchaseOrderAllBought}
        revisionSwitching={switching || !revisionAligned || creatingPurchaseOrder}
        onCreatePurchaseOrder={() => void handleCreatePurchaseOrder()}
        onOpenPurchaseOrder={onOpenPurchaseOrder}
        onCopy={(current) =>
          void copyQuotationToClipboard(current, navigator.clipboard, pushToast)
        }
        closure={closure}
        isAdmin={isAdmin}
        closurePending={closurePending}
        onCloseQuotation={
          onCloseQuotation === undefined
            ? undefined
            : () => {
                setClosureError(null);
                setCloseDialogOpen(true);
              }
        }
        onReopenQuotation={
          onReopenQuotation === undefined
            ? undefined
            : () => void handleReopenQuotation()
        }
      />

      <NoteCard source={quotation.Note} />

      <Card className="border-internal-200 bg-internal-50/40 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <SectionHeading title="Internal record" />
            <h2 className="text-title font-semibold text-ink-950">
              Line economics and totals
            </h2>
            <p className="mt-1 max-w-2xl text-small text-ink-500">
              Retained for internal review. None of these values appear in the
              customer quotation.
            </p>
          </div>
          <Badge tone="internal">Internal only</Badge>
        </div>

        <div className="mt-5 overflow-x-auto scroll-thin rounded-lg border border-internal-200 bg-white">
          <table className="w-full min-w-[860px] table-fixed text-left text-body">
            <colgroup>
              <col className="w-12" />
              <col />
              <col className="w-24" />
              <col className="w-56" />
              <col className="w-48" />
            </colgroup>
            <thead>
              <tr className="border-b border-rule bg-paper-subtle text-micro uppercase tracking-[0.1em] text-ink-500">
                <th className="px-4 py-2.5 font-medium">No</th>
                <th className="px-4 py-2.5 font-medium">Description</th>
                <th className="px-4 py-2.5 text-center font-medium">Qty</th>
                <th className="px-4 py-2.5 text-right font-medium">
                  Unit after margin
                </th>
                <th className="px-4 py-2.5 text-right font-medium">
                  Total after margin
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {quotation.Items.map((item) => (
                <tr key={item.ItemNo} className="align-top">
                  <td className="tnum px-4 py-2.5 text-ink-400">
                    {item.ItemNo}
                  </td>
                  <td className="whitespace-pre-wrap break-words px-4 py-2.5 text-body leading-relaxed text-ink-700">
                    {item.Description}
                  </td>
                  <td className="px-4 py-2.5 text-center text-body tnum text-ink-700">
                    {item.Qty} {item.UoM}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="tnum text-body font-medium text-ink-900">
                      {decorateMoney(entry, item.DisplayMarginalizedUnit)}
                    </div>
                    {item.DiscountEnabled ? (
                      <div className="tnum mt-0.5 text-caption text-accent-700">
                        −{item.DiscountPercent}% off · was{" "}
                        {formatMoney(entry, item.ListUnitPrice)}
                      </div>
                    ) : null}
                    <div className="tnum mt-0.5 text-caption text-internal-700">
                      {item.MarginEnabled
                        ? `+${item.MarginPercent}% · ${signedMoney(entry, item.MarginAmount)}`
                        : "No margin"}
                    </div>
                  </td>
                  <td className="tnum px-4 py-2.5 text-right text-body text-ink-900">
                    {decorateMoney(entry, item.DisplayMarginalizedTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 grid items-start gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-rule bg-white p-4">
            <p className="text-caption font-medium uppercase tracking-[0.14em] text-ink-500">
              Original baseline
            </p>
            <dl className="mt-2.5 divide-y divide-rule">
              <DetailRow
                label="Cost total (undiscounted)"
                value={quotation.DisplayOriginalGrand}
                currency={entry}
              />
            </dl>
          </div>
          <div className="rounded-lg border border-rule bg-white p-4">
            <p className="text-caption font-medium uppercase tracking-[0.14em] text-ink-500">
              Marginalized result
            </p>
            <dl className="mt-2.5 divide-y divide-rule">
              <DetailRow
                label="Customer subtotal"
                value={quotation.DisplayMarginalizedSubtotal}
                currency={entry}
              />
              {quotation.MarginalizedDiscount > 0 ? (
                <DetailRow
                  label={`Discount ${quotation.DiscountPercent}% (on the price)`}
                  value={`−${quotation.DisplayMarginalizedDiscount}`}
                  currency={entry}
                />
              ) : null}
              <DetailRow
                label="Grand total before tax"
                value={quotation.DisplayMarginalizedGrand}
                currency={entry}
              />
              {quotation.PpnAmount > 0 ? (
                <DetailRow
                  label="PPN 11% (on the quotation)"
                  value={`+${quotation.DisplayPpn}`}
                  currency={entry}
                />
              ) : null}
              {quotation.TaxAmount > 0 ? (
                <DetailRow
                  label={`Services tax, internal: ${taxDetailLabel(quotation)}`}
                  value={quotation.DisplayTax}
                  currency={entry}
                />
              ) : null}
              <DetailRow
                label="Grand total after tax"
                value={quotation.DisplayMarginalizedAfterTax}
                currency={entry}
              />
              <DetailRow label="Nett profit" value={quotation.DisplayNett} currency={entry} strong />
            </dl>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <header className="border-b border-rule px-5 py-4">
          <h2 className="text-title font-semibold text-ink-950">
            Customer copy
          </h2>
          <p className="mt-1 text-small text-ink-500">
            The rendered quotation as the customer receives it. Margin, tax,
            and nett profit are excluded.
          </p>
        </header>
        <div className="bg-paper-muted p-3 lg:p-5">
          <iframe
            title="Rendered quotation"
            srcDoc={quotation.HTMLSnapshot}
            sandbox=""
            className="h-[min(820px,72vh)] min-h-[420px] w-full border-0 bg-white shadow-card"
          />
        </div>
      </Card>

      <QuotationCloseDialog
        open={closeDialogOpen}
        isAdmin={isAdmin}
        quotationNumber={quotation.QuoteNumber}
        pending={closurePending}
        error={closureError}
        onCancel={() => {
          if (closurePending) return;
          setCloseDialogOpen(false);
          setClosureError(null);
        }}
        onConfirm={(reason) => void handleCloseQuotation(reason)}
      />
    </section>
  );
}

function DetailRow({
  label,
  value,
  currency,
  strong = false,
}: {
  label: string;
  value: string;
  currency: CurrencyInfo;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-small text-ink-500">{label}</dt>
      <dd
        className={`tnum text-small ${
          strong ? "font-semibold text-ink-950" : "text-ink-900"
        }`}
      >
        {decorateMoney(currency, value)}
      </dd>
    </div>
  );
}
