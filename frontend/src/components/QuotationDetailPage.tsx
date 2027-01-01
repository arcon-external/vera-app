import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  GetPOSourceOccupancy,
  GetQuotationRevision,
} from "@backend/backend/Quotation";
import { GetCurrencyCatalogue } from "@backend/backend/AdminAPI";
import type {
  ArchivedQuotation,
  ArchivedQuotationItem,
  ArchivedQuotationSubItem,
} from "../archive";
import { resolveCurrencyEntry } from "../archive";
import { errorMessage } from "../errors";
import {
  blendedMargin,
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

function displayOrMoney(
  currency: CurrencyInfo,
  display: string,
  minor: number
): string {
  return display !== ""
    ? decorateMoney(currency, display)
    : formatMoney(currency, minor);
}

function signedProfitMoney(currency: CurrencyInfo, value: number): string {
  return value < 0
    ? `−${formatMoney(currency, Math.abs(Math.trunc(value)))}`
    : formatMoney(currency, Math.trunc(value));
}

function formatRatioPercent(delta: number, base: number): string | null {
  const safeBase = Math.trunc(base);
  if (!Number.isFinite(delta) || !Number.isFinite(base) || safeBase <= 0) {
    return null;
  }
  const abs = Math.abs(Math.trunc(delta));
  const sign = delta < 0 ? "−" : "";
  const tenths = Math.floor((abs * 2000 + safeBase) / (2 * safeBase));
  const whole = Math.trunc(tenths / 10);
  const fraction = tenths % 10;
  return `${sign}${whole}${fraction === 0 ? "" : `,${fraction}`}%`;
}

function itemBaseUnit(item: ArchivedQuotationItem): {
  amount: number;
  display: string;
} {
  const raw = item as ArchivedQuotationItem & {
    OriginalUnitPrice?: number;
    DisplayOriginalUnit?: string;
    DisplayOriginalUnitPrice?: string;
  };
  const amount =
    typeof raw.OriginalUnitPrice === "number"
      ? raw.OriginalUnitPrice
      : item.UnitPrice;
  const display =
    raw.DisplayOriginalUnit ??
    raw.DisplayOriginalUnitPrice ??
    item.DisplayUnitPrice ??
    "";
  return { amount, display };
}

function effectiveNetMargin(marginAmount: number, computed: number): number {
  const field = Math.trunc(marginAmount);
  return field !== 0 ? field : computed;
}

function lineMarginCue(
  currency: CurrencyInfo,
  marginEnabled: boolean,
  marginPercent: number,
  netMargin: number
): { text: string; negative: boolean } {
  if (marginEnabled) {
    return {
      text: `+${marginPercent}% · ${signedMoney(currency, netMargin)}`,
      negative: netMargin < 0,
    };
  }
  if (netMargin < 0) {
    return { text: signedMoney(currency, netMargin), negative: true };
  }
  if (netMargin === 0) {
    return { text: "No margin", negative: false };
  }
  return { text: signedMoney(currency, netMargin), negative: false };
}

function packageBlendedCue(
  currency: CurrencyInfo,
  costTotal: number,
  sellTotal: number
): { text: string; negative: boolean } {
  const delta = sellTotal - costTotal;
  if (delta === 0) {
    return { text: "No margin", negative: false };
  }
  const signed = signedMoney(currency, delta);
  if (costTotal <= 0) {
    return { text: signed, negative: delta < 0 };
  }
  const blended = blendedMargin(costTotal, sellTotal);
  const sign = blended.percent < 0 ? "−" : "";
  const percentText = `${blended.approx ? "≈" : ""}${sign}${Math.abs(
    blended.percent
  )}%`;
  return {
    text: `${percentText} blended · ${signed}`,
    negative: delta < 0,
  };
}

function packageTotals(subs: ArchivedQuotationSubItem[]): {
  cost: number;
  sell: number;
  list: number;
} {
  let cost = 0;
  let sell = 0;
  let list = 0;
  for (const sub of subs) {
    const qty = Math.trunc(sub.Qty);
    cost += qty * Math.trunc(sub.OriginalUnitPrice);
    const subSell = Math.trunc(sub.MarginalizedTotal);
    sell +=
      subSell !== 0
        ? subSell
        : qty * Math.trunc(sub.MarginalizedUnitPrice);
    list += qty * Math.trunc(sub.ListUnitPrice);
  }
  return { cost, sell, list };
}

function packageDiscountLabel(
  currency: CurrencyInfo,
  listTotal: number,
  sellTotal: number,
  discountPercent: number
): string | null {
  if (listTotal <= 0) return null;
  const discountTotal = listTotal - sellTotal;
  const effective =
    discountTotal > 0
      ? Math.floor((discountTotal * 100) / listTotal)
      : discountPercent;
  return `−${effective}% off · was ${formatMoney(currency, listTotal)}`;
}
import { useToast } from "../toast";
import { copyQuotationToClipboard } from "../quotationClipboard";
import { NoteCard } from "./NoteCard";
import { QuotationCloseDialog } from "./QuotationCloseDialog";
import { QuotationCorrectionDialog } from "./QuotationCorrectionDialog";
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
  validUntil?: string | null;
}

const OPEN_CLOSURE: QuotationClosureStatus = {
  closed: false,
  closedAt: null,
  closedByName: "",
  closedReason: "",
  expiredUnclosed: false,
  validUntil: null,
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
  onCorrectQuotation?: (quotation: ArchivedQuotation, reason: string) => Promise<void> | void;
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
  onCorrectQuotation?: () => void;
  correctBlockedReason?: string;
  correctionPending?: boolean;
}

function correctionBlockedMessage(reason: string | undefined): string {
  switch (reason) {
    case "quotation_closed":
      return "Reopen the quotation before correcting";
    case "revision_not_latest":
      return "Only the latest revision can be corrected";
    case "revision_has_purchase_orders":
      return "This revision is referenced by purchase orders; issue a new revision instead";
    default:
      return "This revision cannot be corrected right now";
  }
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
  onCorrectQuotation,
  correctBlockedReason,
  correctionPending = false,
}: QuotationDetailHeaderProps) {
  const revisionLabel = padRevision(quotation.RevisionNumber);
  const canCorrect = quotation.CanCorrectSameRevision === true;
  const correctionTitle = canCorrect
    ? `Replace revision ${revisionLabel} in place; the old QR becomes superseded`
    : correctionBlockedMessage(correctBlockedReason ?? quotation.SameRevisionCorrectionBlockedReason);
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
            <Badge tone="warning">
              {`Expired${closure.validUntil ? ` ${closure.validUntil}` : ""}`}
            </Badge>
          ) : purchaseOrderAllBought ? (
            <Badge tone="success">Target met</Badge>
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
          <Button
            variant="secondary"
            aria-label={`Correct Rev ${revisionLabel}`}
            title={correctionTitle}
            disabled={!canCorrect || correctionPending}
            onClick={onCorrectQuotation}
          >
            Correct Rev {revisionLabel}
          </Button>
          <Button variant="primary" onClick={onEdit}>
            Edit revision {padRevision(quotation.RevisionNumber)}
          </Button>
        </div>
      </div>
      <p className="mt-2 max-w-3xl text-body text-ink-500">
        {quotation.CustomerName}: {quotation.Subject}
      </p>
      {!closure.closed && closure.expiredUnclosed ? (
        <p className="mt-2 max-w-3xl text-small text-internal-700">
          {`Passed validity date${
            closure.validUntil ? ` (${closure.validUntil})` : ""
          }. Creating a PO will ask you to accept the late order.`}
        </p>
      ) : null}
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
  onCorrectQuotation,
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
  const [correctionDialogOpen, setCorrectionDialogOpen] = useState(false);
  const [correctionPending, setCorrectionPending] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);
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

  const handleConfirmCorrection = useCallback(
    async (reason: string) => {
      if (quotation === null || onCorrectQuotation === undefined) return;
      setCorrectionPending(true);
      setCorrectionError(null);
      try {
        await onCorrectQuotation(quotation, reason);
        setCorrectionDialogOpen(false);
      } catch (error) {
        setCorrectionError(
          errorMessage(error, "The quotation could not be corrected.")
        );
      } finally {
        setCorrectionPending(false);
      }
    },
    [quotation, onCorrectQuotation]
  );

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
    validUntil: quotation.ValidUntil ?? null,
  };

  const customerTotal =
    Math.trunc(quotation.MarginalizedGrand) + Math.trunc(quotation.PpnAmount);
  const grandAfterTaxLabel =
    quotation.PpnAmount > 0
      ? "Grand total after tax — Customer grand total (incl. PPN)"
      : quotation.TaxAmount > 0
        ? "Grand total after tax (internal)"
        : "Grand total after tax";
  const grandAfterTaxValue =
    quotation.PpnAmount > 0
      ? customerTotal
      : quotation.TaxAmount > 0
        ? Math.trunc(quotation.MarginalizedGrand) -
          Math.trunc(quotation.TaxAmount)
        : Math.trunc(quotation.MarginalizedGrand);
  const customerSubtitle =
    quotation.PpnAmount > 0
      ? `Incl. 11% PPN · before tax ${formatMoney(
          entry,
          Math.trunc(quotation.MarginalizedGrand)
        )}`
      : quotation.MarginalizedDiscount > 0
        ? `${quotation.DiscountPercent}% discount · ex-tax`
        : quotation.TaxAmount > 0
          ? "Ex-tax · before PPH23"
          : "Ex-tax · no PPN added";
  const nett = Math.trunc(quotation.NettProfit);
  const sellRatio = formatRatioPercent(
    nett,
    Math.trunc(quotation.MarginalizedGrand)
  );
  const nettSubtitleParts: string[] = [];
  if (sellRatio !== null) nettSubtitleParts.push(`${sellRatio} of sell`);
  if (quotation.PpnAmount > 0) {
    nettSubtitleParts.push("excludes PPN");
  } else if (quotation.TaxAmount > 0) {
    nettSubtitleParts.push("after PPH23");
  }
  const nettSubtitle = nettSubtitleParts.join(" · ");
  const nettToneClass =
    nett > 0
      ? "text-success-700"
      : nett < 0
        ? "text-danger-700"
        : "text-ink-950";
  const nettLabelToneClass =
    nett > 0
      ? "text-success-700"
      : nett < 0
        ? "text-danger-700"
        : "text-ink-500";
  const taxNotes: string[] = [];
  if (quotation.PpnAmount > 0) {
    taxNotes.push("PPN is collected for the state and is not profit.");
  }
  if (quotation.TaxAmount > 0) {
    taxNotes.push("PPH23 is deducted internally before nett profit.");
  }
  const taxNote = taxNotes.join(" ");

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
        onCorrectQuotation={
          onCorrectQuotation === undefined
            ? undefined
            : () => {
                setCorrectionError(null);
                setCorrectionDialogOpen(true);
              }
        }
        correctBlockedReason={quotation.SameRevisionCorrectionBlockedReason}
        correctionPending={correctionPending}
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

        <div className="mt-5 hidden overflow-x-auto scroll-thin rounded-lg border border-internal-200 bg-white md:block">
          <table className="w-full min-w-[960px] table-fixed text-left text-body">
            <caption className="sr-only">Internal line economics</caption>
            <colgroup>
              <col className="w-12" />
              <col />
              <col className="w-24" />
              <col className="w-40" />
              <col className="w-52" />
              <col className="w-40" />
            </colgroup>
            <thead>
              <tr className="border-b border-rule bg-paper-subtle text-micro uppercase tracking-[0.1em] text-ink-500">
                <th scope="col" className="px-4 py-2.5 font-medium">
                  No
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Description
                </th>
                <th scope="col" className="px-4 py-2.5 text-center font-medium">
                  Qty
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  Unit cost
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  Unit after margin
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  Total after margin
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {quotation.Items.map((item) => {
                const subs = item.Subs ?? [];
                const isPackage = subs.length > 0;
                const base = itemBaseUnit(item);
                const totals = isPackage ? packageTotals(subs) : null;
                const itemCue = lineMarginCue(
                  entry,
                  item.MarginEnabled,
                  item.MarginPercent,
                  effectiveNetMargin(
                    item.MarginAmount,
                    Math.trunc(item.MarginalizedUnitPrice) - base.amount
                  )
                );
                const packageCue =
                  totals === null
                    ? null
                    : packageBlendedCue(entry, totals.cost, totals.sell);
                const hasSubDiscount = subs.some(
                  (sub) => sub.DiscountEnabled || sub.DiscountAmount > 0
                );
                const packageDiscount =
                  totals !== null && hasSubDiscount
                    ? packageDiscountLabel(
                        entry,
                        totals.list,
                        totals.sell,
                        item.DiscountPercent
                      )
                    : null;
                return (
                  <Fragment key={item.ItemNo}>
                    <tr
                      className={`align-top ${
                        isPackage ? "bg-internal-50/20" : ""
                      }`}
                    >
                      <td className="tnum px-4 py-2.5 text-ink-400">
                        {item.ItemNo}
                      </td>
                      <td className="whitespace-pre-wrap break-words px-4 py-2.5 text-body leading-relaxed text-ink-700">
                        <div>{item.Description}</div>
                        {isPackage ? (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <Badge tone="neutral">
                              {`PACKAGE · ${subs.length} SUB-ITEMS`}
                            </Badge>
                            <span className="text-caption text-ink-500">
                              {item.ShowSubPrices
                                ? "Prices itemized on customer copy"
                                : "Prices rolled up on customer copy"}
                            </span>
                          </div>
                        ) : null}
                      </td>
                      <td className="tnum whitespace-nowrap px-4 py-2.5 text-center text-body text-ink-700">
                        {item.Qty} {item.UoM}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="tnum whitespace-nowrap text-body font-medium text-ink-900">
                          {totals !== null
                            ? formatMoney(entry, totals.cost)
                            : displayOrMoney(entry, base.display, base.amount)}
                        </div>
                        {totals !== null ? (
                          <div className="mt-0.5 text-caption text-ink-500">
                            sum of {subs.length} sub-items
                          </div>
                        ) : item.Qty > 1 ? (
                          <div className="tnum mt-0.5 whitespace-nowrap text-caption text-ink-500">
                            cost{" "}
                            {formatMoney(entry, item.Qty * base.amount)}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {totals !== null ? (
                          <>
                            <div className="tnum whitespace-nowrap text-body font-medium text-ink-900">
                              {formatMoney(entry, totals.sell)}
                            </div>
                            {packageDiscount !== null ? (
                              <div className="tnum mt-0.5 text-caption text-accent-700">
                                {packageDiscount}
                              </div>
                            ) : null}
                            {packageCue !== null ? (
                              <div
                                className={`tnum mt-0.5 text-caption ${
                                  packageCue.negative
                                    ? "text-danger-700"
                                    : "text-internal-700"
                                }`}
                              >
                                {packageCue.text}
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <>
                            <div className="tnum whitespace-nowrap text-body font-medium text-ink-900">
                              {displayOrMoney(
                                entry,
                                item.DisplayMarginalizedUnit,
                                item.MarginalizedUnitPrice
                              )}
                            </div>
                            {item.DiscountEnabled ? (
                              <div className="tnum mt-0.5 text-caption text-accent-700">
                                −{item.DiscountPercent}% off · was{" "}
                                {formatMoney(entry, item.ListUnitPrice)}
                              </div>
                            ) : null}
                            <div
                              className={`tnum mt-0.5 text-caption ${
                                itemCue.negative
                                  ? "text-danger-700"
                                  : "text-internal-700"
                              }`}
                            >
                              {itemCue.text}
                            </div>
                          </>
                        )}
                      </td>
                      <td className="tnum whitespace-nowrap px-4 py-2.5 text-right text-body text-ink-900">
                        {totals !== null
                          ? formatMoney(entry, totals.sell)
                          : displayOrMoney(
                              entry,
                              item.DisplayMarginalizedTotal,
                              item.MarginalizedTotal
                            )}
                      </td>
                    </tr>
                    {subs.map((sub) => {
                      const details = sub.Details ?? [];
                      const subMargin = effectiveNetMargin(
                        sub.MarginAmount,
                        Math.trunc(sub.MarginalizedUnitPrice) -
                          Math.trunc(sub.OriginalUnitPrice)
                      );
                      const subCue = lineMarginCue(
                        entry,
                        sub.MarginEnabled,
                        sub.MarginPercent,
                        subMargin
                      );
                      return (
                        <tr
                          key={`${item.ItemNo}.${sub.SubNo}`}
                          className="align-top bg-paper-subtle/30"
                        >
                          <td className="tnum whitespace-nowrap px-4 py-2 pl-6 text-caption text-ink-400">
                            {`${item.ItemNo}.${sub.SubNo}`}
                          </td>
                          <td className="whitespace-pre-wrap break-words border-l-2 border-internal-200 px-3 py-2 text-caption leading-relaxed text-ink-600">
                            <div>{sub.Description}</div>
                            {details.length > 0 ? (
                              <ul className="mt-0.5 space-y-0.5">
                                {details.map((detail, detailIndex) => (
                                  <li
                                    key={detailIndex}
                                    className="text-ink-400"
                                  >
                                    · {detail}
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                          </td>
                          <td className="tnum whitespace-nowrap px-4 py-2 text-center text-caption text-ink-500">
                            {sub.Qty} {sub.UoM}
                          </td>
                          <td className="px-4 py-2 text-right">
                            <div className="tnum whitespace-nowrap text-caption font-medium text-ink-800">
                              {displayOrMoney(
                                entry,
                                sub.DisplayOriginalUnit,
                                sub.OriginalUnitPrice
                              )}
                            </div>
                            {sub.Qty > 1 ? (
                              <div className="tnum mt-0.5 whitespace-nowrap text-caption text-ink-500">
                                cost{" "}
                                {formatMoney(
                                  entry,
                                  Math.trunc(sub.Qty) *
                                    Math.trunc(sub.OriginalUnitPrice)
                                )}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-2 text-right">
                            <div className="tnum whitespace-nowrap text-caption font-medium text-ink-800">
                              {displayOrMoney(
                                entry,
                                sub.DisplayMarginalizedUnit,
                                sub.MarginalizedUnitPrice
                              )}
                            </div>
                            {sub.DiscountEnabled ? (
                              <div className="tnum mt-0.5 text-caption text-accent-700">
                                −{sub.DiscountPercent}% off · was{" "}
                                {formatMoney(entry, sub.ListUnitPrice)}
                              </div>
                            ) : null}
                            <div
                              className={`tnum mt-0.5 text-caption ${
                                subCue.negative
                                  ? "text-danger-700"
                                  : "text-internal-700"
                              }`}
                            >
                              {subCue.text}
                            </div>
                          </td>
                          <td className="tnum whitespace-nowrap px-4 py-2 text-right text-caption text-ink-800">
                            {displayOrMoney(
                              entry,
                              sub.DisplayMarginalizedTotal,
                              sub.MarginalizedTotal
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-5 space-y-3 md:hidden">
          {quotation.Items.map((item) => {
            const subs = item.Subs ?? [];
            const isPackage = subs.length > 0;
            const base = itemBaseUnit(item);
            const totals = isPackage ? packageTotals(subs) : null;
            const itemCue = lineMarginCue(
              entry,
              item.MarginEnabled,
              item.MarginPercent,
              effectiveNetMargin(
                item.MarginAmount,
                Math.trunc(item.MarginalizedUnitPrice) - base.amount
              )
            );
            const packageCue =
              totals === null
                ? null
                : packageBlendedCue(entry, totals.cost, totals.sell);
            const hasSubDiscount = subs.some(
              (sub) => sub.DiscountEnabled || sub.DiscountAmount > 0
            );
            const packageDiscount =
              totals !== null && hasSubDiscount
                ? packageDiscountLabel(
                    entry,
                    totals.list,
                    totals.sell,
                    item.DiscountPercent
                  )
                : null;
            return (
              <div
                key={item.ItemNo}
                className="min-w-0 rounded-lg border border-internal-200 bg-white p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="tnum inline-flex min-w-6 items-center justify-center rounded-md bg-paper-subtle px-1.5 py-0.5 text-caption font-medium text-ink-500">
                    {item.ItemNo}
                  </span>
                  <span className="tnum whitespace-nowrap text-caption text-ink-600">
                    {item.Qty} {item.UoM}
                  </span>
                </div>
                <div className="mt-2 whitespace-pre-wrap break-words text-body leading-relaxed text-ink-800">
                  {item.Description}
                </div>
                {isPackage ? (
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Badge tone="neutral">
                      {`PACKAGE · ${subs.length} SUB-ITEMS`}
                    </Badge>
                    <span className="text-caption text-ink-500">
                      {item.ShowSubPrices
                        ? "Prices itemized on customer copy"
                        : "Prices rolled up on customer copy"}
                    </span>
                  </div>
                ) : null}
                <dl className="mt-3 divide-y divide-rule overflow-hidden rounded-md border border-rule">
                  <div className="flex items-start justify-between gap-2.5 px-2.5 py-2">
                    <dt className="min-w-0 text-caption text-ink-500">
                      Unit cost
                    </dt>
                    <dd className="min-w-0 text-right">
                      <div className="tnum whitespace-nowrap text-caption font-medium text-ink-900">
                        {totals !== null
                          ? formatMoney(entry, totals.cost)
                          : displayOrMoney(entry, base.display, base.amount)}
                      </div>
                      {totals !== null ? (
                        <div className="mt-0.5 text-caption text-ink-500">
                          sum of {subs.length} sub-items
                        </div>
                      ) : item.Qty > 1 ? (
                        <div className="tnum mt-0.5 whitespace-nowrap text-caption text-ink-500">
                          cost {formatMoney(entry, item.Qty * base.amount)}
                        </div>
                      ) : null}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-2.5 px-2.5 py-2">
                    <dt className="min-w-0 text-caption text-ink-500">
                      Unit after margin
                    </dt>
                    <dd className="min-w-0 text-right">
                      <div className="tnum whitespace-nowrap text-caption font-medium text-ink-900">
                        {totals !== null
                          ? formatMoney(entry, totals.sell)
                          : displayOrMoney(
                              entry,
                              item.DisplayMarginalizedUnit,
                              item.MarginalizedUnitPrice
                            )}
                      </div>
                      {totals !== null ? (
                        <>
                          {packageDiscount !== null ? (
                            <div className="tnum mt-0.5 text-caption text-accent-700">
                              {packageDiscount}
                            </div>
                          ) : null}
                          {packageCue !== null ? (
                            <div
                              className={`tnum mt-0.5 text-caption ${
                                packageCue.negative
                                  ? "text-danger-700"
                                  : "text-internal-700"
                              }`}
                            >
                              {packageCue.text}
                            </div>
                          ) : null}
                        </>
                      ) : (
                        <>
                          {item.DiscountEnabled ? (
                            <div className="tnum mt-0.5 text-caption text-accent-700">
                              −{item.DiscountPercent}% off · was{" "}
                              {formatMoney(entry, item.ListUnitPrice)}
                            </div>
                          ) : null}
                          <div
                            className={`tnum mt-0.5 text-caption ${
                              itemCue.negative
                                ? "text-danger-700"
                                : "text-internal-700"
                            }`}
                          >
                            {itemCue.text}
                          </div>
                        </>
                      )}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-2.5 px-2.5 py-2">
                    <dt className="min-w-0 text-caption text-ink-500">
                      Total after margin
                    </dt>
                    <dd className="tnum min-w-0 whitespace-nowrap text-right text-caption font-semibold text-ink-950">
                      {totals !== null
                        ? formatMoney(entry, totals.sell)
                        : displayOrMoney(
                            entry,
                            item.DisplayMarginalizedTotal,
                            item.MarginalizedTotal
                          )}
                    </dd>
                  </div>
                </dl>
                {isPackage ? (
                  <div className="mt-3 border-l-2 border-internal-200 pl-2">
                    <p className="text-micro font-medium uppercase tracking-[0.1em] text-ink-500">
                      Sub-items
                    </p>
                    <div className="mt-2 space-y-2">
                      {subs.map((sub) => {
                        const details = sub.Details ?? [];
                        const subMargin = effectiveNetMargin(
                          sub.MarginAmount,
                          Math.trunc(sub.MarginalizedUnitPrice) -
                            Math.trunc(sub.OriginalUnitPrice)
                        );
                        const subCue = lineMarginCue(
                          entry,
                          sub.MarginEnabled,
                          sub.MarginPercent,
                          subMargin
                        );
                        return (
                          <div
                            key={`${item.ItemNo}.${sub.SubNo}`}
                            className="min-w-0 rounded-md border border-rule bg-paper-subtle/30 p-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="tnum text-caption font-medium text-ink-500">
                                {`${item.ItemNo}.${sub.SubNo}`}
                              </span>
                              <span className="tnum whitespace-nowrap text-caption text-ink-600">
                                {sub.Qty} {sub.UoM}
                              </span>
                            </div>
                            <div className="mt-1.5 whitespace-pre-wrap break-words text-caption leading-relaxed text-ink-700">
                              {sub.Description}
                            </div>
                            {details.length > 0 ? (
                              <ul className="mt-0.5 space-y-0.5 text-caption">
                                {details.map((detail, detailIndex) => (
                                  <li
                                    key={detailIndex}
                                    className="break-words text-ink-400"
                                  >
                                    · {detail}
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                            <dl className="mt-2 divide-y divide-rule overflow-hidden rounded-md border border-rule bg-white">
                              <div className="flex items-start justify-between gap-2.5 px-2.5 py-2">
                                <dt className="min-w-0 text-caption text-ink-500">
                                  Unit cost
                                </dt>
                                <dd className="min-w-0 text-right">
                                  <div className="tnum whitespace-nowrap text-caption font-medium text-ink-900">
                                    {displayOrMoney(
                                      entry,
                                      sub.DisplayOriginalUnit,
                                      sub.OriginalUnitPrice
                                    )}
                                  </div>
                                  {sub.Qty > 1 ? (
                                    <div className="tnum mt-0.5 whitespace-nowrap text-caption text-ink-500">
                                      cost{" "}
                                      {formatMoney(
                                        entry,
                                        Math.trunc(sub.Qty) *
                                          Math.trunc(sub.OriginalUnitPrice)
                                      )}
                                    </div>
                                  ) : null}
                                </dd>
                              </div>
                              <div className="flex items-start justify-between gap-2.5 px-2.5 py-2">
                                <dt className="min-w-0 text-caption text-ink-500">
                                  Unit after margin
                                </dt>
                                <dd className="min-w-0 text-right">
                                  <div className="tnum whitespace-nowrap text-caption font-medium text-ink-900">
                                    {displayOrMoney(
                                      entry,
                                      sub.DisplayMarginalizedUnit,
                                      sub.MarginalizedUnitPrice
                                    )}
                                  </div>
                                  {sub.DiscountEnabled ? (
                                    <div className="tnum mt-0.5 text-caption text-accent-700">
                                      −{sub.DiscountPercent}% off · was{" "}
                                      {formatMoney(entry, sub.ListUnitPrice)}
                                    </div>
                                  ) : null}
                                  <div
                                    className={`tnum mt-0.5 text-caption ${
                                      subCue.negative
                                        ? "text-danger-700"
                                        : "text-internal-700"
                                    }`}
                                  >
                                    {subCue.text}
                                  </div>
                                </dd>
                              </div>
                              <div className="flex items-baseline justify-between gap-2.5 px-2.5 py-2">
                                <dt className="min-w-0 text-caption text-ink-500">
                                  Sub-item total
                                </dt>
                                <dd className="tnum min-w-0 whitespace-nowrap text-right text-caption font-semibold text-ink-950">
                                  {displayOrMoney(
                                    entry,
                                    sub.DisplayMarginalizedTotal,
                                    sub.MarginalizedTotal
                                  )}
                                </dd>
                              </div>
                            </dl>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="mt-5 overflow-hidden rounded-xl border border-rule bg-white">
          <div className="grid grid-cols-1 divide-y divide-rule md:grid-cols-3 md:divide-x md:divide-y-0">
            <div className="px-4 py-4">
              <p className="text-caption font-medium uppercase tracking-[0.14em] text-ink-500">
                Original baseline
              </p>
              <p className="tnum mt-1.5 whitespace-nowrap text-title font-semibold text-ink-950">
                {formatMoney(entry, Math.trunc(quotation.OriginalGrand))}
              </p>
              <p className="mt-1 text-caption text-ink-500">
                Undiscounted supplier cost
              </p>
            </div>
            <div className="px-4 py-4">
              <p className="text-caption font-medium uppercase tracking-[0.14em] text-ink-500">
                Customer total
              </p>
              <p className="tnum mt-1.5 whitespace-nowrap text-title font-semibold text-ink-950">
                {formatMoney(entry, customerTotal)}
              </p>
              <p className="mt-1 text-caption text-ink-500">
                {customerSubtitle}
              </p>
            </div>
            <div className="px-4 py-4">
              <p
                className={`text-caption font-medium uppercase tracking-[0.14em] ${nettLabelToneClass}`}
              >
                {nett < 0 ? "Nett loss" : "Nett profit"}
              </p>
              <p
                className={`tnum mt-1.5 whitespace-nowrap text-title font-semibold ${nettToneClass}`}
              >
                {signedProfitMoney(entry, nett)}
              </p>
              {nettSubtitle !== "" ? (
                <p className="mt-1 text-caption text-ink-500">
                  {nettSubtitle}
                </p>
              ) : null}
            </div>
          </div>
          <dl className="divide-y divide-rule border-t border-rule px-4">
            <DetailRow
              label="Customer subtotal"
              value={formatMoney(entry, Math.trunc(quotation.MarginalizedSubtotal))}
            />
            {quotation.MarginalizedDiscount > 0 ? (
              <DetailRow
                label={`Discount ${quotation.DiscountPercent}% (on the price)`}
                value={`−${formatMoney(
                  entry,
                  Math.trunc(quotation.MarginalizedDiscount)
                )}`}
              />
            ) : null}
            <DetailRow
              label="Grand total before tax"
              value={formatMoney(entry, Math.trunc(quotation.MarginalizedGrand))}
            />
            {quotation.TaxAmount > 0 ? (
              <DetailRow
                label="Profit before PPH23"
                value={signedProfitMoney(entry, quotation.ProfitAmount)}
              />
            ) : null}
            {quotation.PpnAmount > 0 ? (
              <DetailRow
                label="PPN 11% (on the quotation)"
                value={`+${formatMoney(entry, Math.trunc(quotation.PpnAmount))}`}
              />
            ) : null}
            {quotation.TaxAmount > 0 ? (
              <DetailRow
                label={`Services tax, internal: ${taxDetailLabel(quotation)}`}
                value={`−${formatMoney(
                  entry,
                  Math.trunc(quotation.TaxAmount)
                )}`}
              />
            ) : null}
            <DetailRow
              label={grandAfterTaxLabel}
              value={formatMoney(entry, grandAfterTaxValue)}
              strong
            />
          </dl>
          {taxNote !== "" ? (
            <p className="border-t border-rule px-4 py-3 text-caption text-ink-500">
              {taxNote}
            </p>
          ) : null}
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
      <QuotationCorrectionDialog
        open={correctionDialogOpen}
        quotationNumber={quotation.QuoteNumber}
        revision={quotation.RevisionNumber}
        pending={correctionPending}
        error={correctionError}
        onCancel={() => {
          if (correctionPending) return;
          setCorrectionDialogOpen(false);
          setCorrectionError(null);
        }}
        onConfirm={(reason) => void handleConfirmCorrection(reason)}
      />
    </section>
  );
}

function DetailRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="min-w-0 text-small text-ink-500">{label}</dt>
      <dd
        className={`tnum shrink-0 whitespace-nowrap text-small ${
          strong ? "font-semibold text-ink-950" : "text-ink-900"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
