import { Fragment, useEffect, useRef, useState } from "react";
import {
  AssignPurchaseOrderConfirmationNumber,
  GetPurchaseOrderHistory,
} from "@backend/backend/Quotation";
import { errorMessage } from "../errors";
import { formatMoney, type CurrencyInfo } from "../format";
import {
  effectiveParentDescription,
  groupPurchaseOrderLines,
} from "../purchaseOrderLines";
import type { PurchaseOrderHistoryEntry } from "../poCorrection";
import {
  evaluateReview,
  sourceLineLabel,
  type POReviewChoice,
  type POReviewDecisions,
  type PurchaseOrderReviewDTO,
  type PurchaseOrderSourceDTO,
  type PurchaseOrderSourceLineDTO,
} from "../poFinalize";
import {
  canAssignConfirmationNumber,
  confirmationNumberLabel,
  confirmationNumberOf,
  initialPurchaseOrderEditorState,
  MAX_EXACT_MINOR,
  purchaseOrderBusinessCategoryLabel,
  type PurchaseOrderDTO,
  type PurchaseOrderEditorState,
  type PurchaseOrderLine,
  type PurchaseOrderUpdateInput,
} from "../purchaseOrder";
import type {
  PurchaseOrderDocumentState,
  PurchaseOrderDocumentStateDTO,
} from "../purchaseOrderDocument";
import { sourceReferenceLabel, sourceRepairActionLabel } from "../poRepair";
import {
  acceptedLateValidityLabel,
  lateValidityBannerCopy,
  lateValidityNoteError,
  MAX_LATE_VALIDITY_NOTE_LENGTH,
  type LateValidityWarning,
} from "../poLateValidity";
import type { ReconciliationHistoryInput } from "../poReconciliationHistory";
import { customerPOHeaderOf } from "../poCustomerView";
import {
  AcknowledgedChip,
  DiffChoice,
  DiffDivider,
  DiffStatusChip,
  DiffSummary,
  DiffValue,
  EmptyValue,
  LineMatchRow,
} from "./PODiff";
import { PurchaseOrderDocumentPanel } from "./PurchaseOrderDocumentPanel";
import { PurchaseOrderCustomerView } from "./PurchaseOrderCustomerView";
import { PurchaseOrderHistoryPanel } from "./PurchaseOrderHistoryPanel";
import {
  SavedReconciliationPanel,
  SavedReconciliationTrigger,
  useSavedReconciliation,
  type ReconciliationHistoryTransport,
  type SavedReconciliationState,
} from "./PurchaseOrderReconciliationHistory";
import { PurchaseOrderTotals } from "./PurchaseOrderTotals";
import { Select } from "./Select";
import { Badge, Button, Card, SectionHeading, StatusBanner, fieldClass } from "./ui";

const isMoneyDifference = (key: string): boolean => key.endsWith(":unitPrice");

function ExtraAcknowledgement({
  lineNumber,
  acknowledged,
  receipt,
  onToggle,
}: {
  lineNumber: number;
  acknowledged: boolean;
  receipt: boolean;
  onToggle: () => void;
}) {
  if (receipt) {
    return (
      <p className="mr-auto text-caption text-ink-600">
        {acknowledged
          ? "acknowledged as extra in the pane."
          : "needs acknowledgement in the reconciliation pane. Return to entry and resolve it there."}
      </p>
    );
  }
  return (
    <label className="flex items-center gap-2 text-small text-ink-700">
      <input
        type="checkbox"
        className="h-4 w-4 accent-accent-700"
        aria-label={`Acknowledge line ${lineNumber} as extra`}
        checked={acknowledged}
        onChange={onToggle}
      />
      <span>Acknowledge as extra</span>
    </label>
  );
}

function MissingAcknowledgement({
  lineLabel,
  acknowledged,
  receipt,
  onToggle,
}: {
  lineLabel: string;
  acknowledged: boolean;
  receipt: boolean;
  onToggle: () => void;
}) {
  if (receipt) return null;
  return (
    <label className="flex items-center gap-2 text-small text-ink-700">
      <input
        type="checkbox"
        className="h-4 w-4 accent-accent-700"
        aria-label={`Acknowledge omission of quotation line ${lineLabel}`}
        checked={acknowledged}
        onChange={onToggle}
      />
      <span>Acknowledge omission</span>
    </label>
  );
}

export interface PurchaseOrderDifferenceReviewViewProps {
  state: PurchaseOrderEditorState;
  source: PurchaseOrderSourceDTO;
  currency: CurrencyInfo;
  quoteNumber: string;
  mode?: "finalize" | "repair";
  documentState: PurchaseOrderDocumentState;
  decisions: POReviewDecisions;
  acknowledgedMissing: string[];
  acknowledgedExtra: number[];
  onDecision: (key: string, choice: POReviewChoice) => void;
  onToggleMissing: (label: string) => void;
  onToggleExtra: (lineNumber: number) => void;
  onMatchChange: (lineKey: number, source: PurchaseOrderSourceLineDTO | null) => void;
  onBack: () => void;
  onContinue: () => void;
  ppnBpsOverride?: number;
  currencyRemedy?: string;
  busy?: boolean;
  blocked?: boolean;
  receiptResolvedKeys?: string[];
  receiptAckedMissing?: string[];
  receiptAckedExtra?: number[];
  hasSession?: boolean;
  onEditDifference?: (key: string, label: string) => void;
  onEditLine?: (lineNumber: number) => void;
}

export function PurchaseOrderDifferenceReviewView({
  state,
  source,
  currency,
  quoteNumber,
  mode = "finalize",
  documentState,
  decisions,
  acknowledgedMissing,
  acknowledgedExtra,
  onDecision,
  onToggleMissing,
  onToggleExtra,
  onMatchChange,
  onBack,
  onContinue,
  ppnBpsOverride,
  currencyRemedy,
  busy = false,
  blocked = false,
  receiptResolvedKeys = [],
  receiptAckedMissing = [],
  receiptAckedExtra = [],
  hasSession = false,
  onEditDifference,
  onEditLine,
}: PurchaseOrderDifferenceReviewViewProps) {
  const isReceipt = hasSession === true;
  const resolvedSet = new Set(receiptResolvedKeys);
  const ackedMissingSet = new Set(receiptAckedMissing);
  const ackedExtraSet = new Set(receiptAckedExtra);
  const showReceipt = isReceipt;
  const repairing = mode === "repair";
  const currencyMismatch = source.Currency !== state.currency;
  const evaluation = evaluateReview(
    state,
    source,
    currency,
    decisions,
    acknowledgedMissing,
    acknowledgedExtra,
    { advisory: !repairing }
  );
  const comparison = evaluation.comparison;
  const matchedByLineKey = new Map<number, PurchaseOrderSourceLineDTO>();
  for (const pair of comparison.matched) {
    matchedByLineKey.set(pair.line.key, pair.source);
  }
  const sourceOptions = [
    { value: "", label: "Extra line (no quotation match)" },
    ...source.Lines.map((line) => ({
      value: line.LineLabel,
      label: sourceLineLabel(line),
    })),
  ];
  const reviewGroups = groupPurchaseOrderLines(state.lines);

  const acknowledgedExtraRow = (lineNumber: number) =>
    showReceipt
      ? ackedExtraSet.has(lineNumber)
      : acknowledgedExtra.includes(lineNumber);

  const renderLineMatch = (line: PurchaseOrderLine, displayNumber: string) => {
    const lineNumber =
      state.lines.findIndex((candidate) => candidate.key === line.key) + 1;
    const current = matchedByLineKey.get(line.key);
    const suggestion = comparison.suggestions.find(
      (candidate) => candidate.lineNumber === lineNumber
    );
    const extra = current === undefined;
    const acked = extra ? acknowledgedExtraRow(lineNumber) : false;
    const action = showReceipt ? (
      <Button
        size="sm"
        aria-label={`Change match for line ${lineNumber}`}
        onClick={() => onEditLine?.(lineNumber)}
      >
        Change
      </Button>
    ) : (
      <div className="grid w-full min-w-0 gap-1.5">
        <span className="min-w-0 text-caption font-medium text-ink-700">
          Quotation match
        </span>
        <Select
          ariaLabel={`Line ${lineNumber} quotation match`}
          className="min-w-0"
          value={current?.LineLabel ?? ""}
          options={sourceOptions}
          onChange={(value) => {
            const label = String(value);
            const chosen =
              source.Lines.find((candidate) => candidate.LineLabel === label) ?? null;
            onMatchChange(line.key, chosen);
          }}
        />
      </div>
    );

    return (
      <div key={line.key} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
        <LineMatchRow
          status={extra ? "extra" : "matched"}
          title={`Line ${displayNumber}: ${line.description || "(no description)"}`}
          detail={
            extra
              ? showReceipt
                ? "Currently extra (no quotation match) · recorded in the pane."
                : "Currently extra (no quotation match)"
              : showReceipt
                ? `Currently quotation line ${current.LineLabel} · recorded in the pane.`
                : `Currently quotation line ${current.LineLabel}`
          }
          po={
            <span className="tnum">
              Line {displayNumber} · {line.uom}
            </span>
          }
          quotation={
            extra ? <EmptyValue /> : <span className="tnum">Quotation line {current.LineLabel}</span>
          }
          note={acked ? <AcknowledgedChip /> : undefined}
          actions={
            <>
              {suggestion !== undefined && !showReceipt ? (
                <p className="mr-auto text-caption text-ink-500">
                  Suggested: quotation line {suggestion.source.LineLabel}.{" "}
                  <button
                    type="button"
                    className="font-medium text-accent-700 underline"
                    aria-label={`Use suggested match for line ${lineNumber}`}
                    onClick={() => onMatchChange(line.key, suggestion.source)}
                  >
                    Use suggestion
                  </button>
                </p>
              ) : null}
              {extra ? (
                <ExtraAcknowledgement
                  lineNumber={lineNumber}
                  acknowledged={acked}
                  receipt={showReceipt}
                  onToggle={() => onToggleExtra(lineNumber)}
                />
              ) : null}
              {action}
            </>
          }
        />
      </div>
    );
  };

  const renderMissingLine = (line: PurchaseOrderSourceLineDTO) => {
    const acked = showReceipt
      ? ackedMissingSet.has(line.LineLabel)
      : acknowledgedMissing.includes(line.LineLabel);
    return (
      <LineMatchRow
        key={line.LineLabel}
        status="missing"
        title={`Quotation line ${line.LineLabel}: ${line.Description || "(no description)"}`}
        detail="On the quotation, not on this purchase order"
        po={<EmptyValue />}
        quotation={
          <span className="tnum">
            Quotation line {line.LineLabel} · {line.UoM}
          </span>
        }
        note={acked ? <AcknowledgedChip /> : undefined}
        actions={
          <>
            {showReceipt ? (
              <p className="mr-auto text-caption text-ink-600">
                {acked
                  ? "omission acknowledged in the pane."
                  : "needs acknowledgement in the reconciliation pane. Return to entry and resolve it there."}
              </p>
            ) : null}
            <MissingAcknowledgement
              lineLabel={line.LineLabel}
              acknowledged={acked}
              receipt={showReceipt}
              onToggle={() => onToggleMissing(line.LineLabel)}
            />
          </>
        }
      />
    );
  };

  return (
    <div className="animate-step-in flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <SectionHeading
              title={
                repairing
                  ? "Review differences against the new source"
                  : "Differences from the quotation (for reports — nothing to resolve)"
              }
              hint={`${quoteNumber} · revision ${source.RevisionNumber}`}
            />
            <p className="mt-1 max-w-3xl text-body text-ink-500">
              {repairing
                ? "Repairing the link moves this saved purchase order to another issued revision. Its current values are the starting point; every value that differs needs an explicit choice before the repair can be saved."
                : "Finalizing records this purchase order's data so later documents can use it. It is not a business approval: the customer's order was already accepted before entry. Differences below are advisory evidence for reports; nothing here needs a decision before Final Save."}
            </p>
            {repairing ? null : (
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge tone="neutral">Advisory evidence</Badge>
                <Badge tone="internal">For reports</Badge>
              </div>
            )}
          </div>
        <Badge tone="accent">{repairing ? "Source repair" : "Final save"}</Badge>
      </div>

      {currencyMismatch ? (
        <StatusBanner tone="danger">
          <span className="block font-medium">
            This purchase order is in {state.currency.toUpperCase()}; quotation{" "}
            {quoteNumber} revision {source.RevisionNumber} is in{" "}
            {source.Currency.toUpperCase()}.
          </span>
          <span className="mt-1 block">
            {currencyRemedy ??
              "Amounts in different currencies are never compared or converted."}
          </span>
        </StatusBanner>
      ) : (
        <StatusBanner tone="info">
          The purchase order is kept in {currency.code}, the currency of quotation{" "}
          {quoteNumber} revision {source.RevisionNumber}. Amounts are compared only
          inside that currency; Vera does not convert between currencies.
        </StatusBanner>
      )}

      <DiffSummary
        differences={comparison.differences.length}
        missing={comparison.missing.length}
        extra={comparison.extraLineNumbers.length}
      />

      <Card className="p-4">
        <SectionHeading
          title="Differing values"
          hint={`${comparison.differences.length} ${
            comparison.differences.length === 1 ? "difference" : "differences"
          }`}
        />
        {comparison.differences.length === 0 ? (
          <p className="mt-2 rounded-lg border border-dashed border-rule px-3 py-4 text-small text-ink-500">
            Every compared value matches the quotation revision.
          </p>
        ) : (
          <div className="mt-2 grid gap-3">
            {comparison.differences.map((difference) => {
              const choice = decisions[difference.key];
              const chosen =
                choice === "po" || choice === "quotation" ? choice : undefined;
              if (showReceipt) {
                const recorded = resolvedSet.has(difference.key) && chosen !== undefined;
                return (
                  <div
                    key={difference.key}
                    role="group"
                    aria-label={difference.label}
                    className="grid gap-2 rounded-lg border border-rule bg-white p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-small font-medium text-ink-900">
                        {difference.label}
                      </p>
                      <DiffStatusChip status="changed" />
                    </div>
                    <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-stretch">
                      <DiffValue
                        side="po"
                        value={difference.poValue}
                        empty={difference.poValue === ""}
                        nowrap={isMoneyDifference(difference.key)}
                        selected={recorded && chosen === "po"}
                        muted={recorded && chosen === "quotation"}
                      />
                      <DiffDivider />
                      <DiffValue
                        side="quotation"
                        value={difference.sourceValue}
                        empty={difference.sourceValue === ""}
                        nowrap={isMoneyDifference(difference.key)}
                        selected={recorded && chosen === "quotation"}
                        muted={recorded && chosen === "po"}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-caption text-ink-500">
                        {recorded
                          ? chosen === "po"
                            ? "PO entry kept in the reconciliation pane."
                            : "Quotation value used from the reconciliation pane."
                          : "Needs review in the reconciliation pane."}
                      </p>
                      <Button
                        size="sm"
                        aria-label={`Change ${difference.label}`}
                        onClick={() => onEditDifference?.(difference.key, difference.label)}
                      >
                        Change
                      </Button>
                    </div>
                  </div>
                );
              }
              return (
                <DiffChoice
                  key={difference.key}
                  label={difference.label}
                  poValue={difference.poValue}
                  quotationValue={difference.sourceValue}
                  choice={chosen}
                  money={isMoneyDifference(difference.key)}
                  onChoose={(side) => onDecision(difference.key, side)}
                />
              );
            })}
          </div>
        )}
        <p className="mt-3 text-caption text-ink-500">
          {showReceipt ? (
            <>
              These are the choices recorded in the reconciliation pane.
              Values that still need review appear below without choices;
              resolve them in the pane.{" "}
              {repairing
                ? "Back without repairing leaves the saved purchase order and its source link unchanged."
                : "Back to entry leaves the purchase order as entered."}
            </>
          ) : (
            <>
              Choose a side for each difference. Use Quotation takes the
              quotation&apos;s value when you continue; Use PO entry keeps
              what you entered.{" "}
              {repairing
                ? "Back without repairing leaves the saved purchase order and its source link unchanged."
                : "Back to entry leaves the purchase order as entered."}
            </>
          )}
        </p>
      </Card>

      <Card className="p-4">
        <SectionHeading
          title="Line matches"
          hint="Matched by reference, not by position"
        />
        <p className="mt-2 text-caption text-ink-500">
          {showReceipt
            ? "Matches are recorded in the reconciliation pane; Change returns to the entry line."
            : "Every line keeps its customer line number. Correct any match that follows a different quotation line; a corrected match is saved on the purchase order line."}
        </p>
        <div className="mt-3 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
          {reviewGroups.map((group, groupIndex) => {
            if (group.groupKey === "") {
              const line = group.lines[0];
              if (line === undefined) return null;
              return renderLineMatch(line, `${groupIndex + 1}`);
            }
            return (
              <div
                key={group.key}
                className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 rounded-lg border border-rule bg-paper-subtle/40 p-3"
              >
                <div className="grid gap-0.5">
                  <p className="text-small font-semibold text-ink-900">
                    {effectiveParentDescription(group)}
                  </p>
                  <p className="text-caption text-ink-500">
                    Line {groupIndex + 1} · {group.lines.length} sub-item
                    {group.lines.length === 1 ? "" : "s"}. Each sub-item keeps
                    its own match.
                  </p>
                </div>
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 pl-3">
                  {group.lines.map((line, subIndex) =>
                    renderLineMatch(
                      line,
                      `${groupIndex + 1}.${subIndex + 1}`
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {comparison.missing.length > 0 ? (
          <div className="mt-4 grid gap-2 border-t border-rule pt-3">
            <p className="text-small font-medium text-ink-700">
              On the quotation, not on this purchase order
            </p>
            {comparison.missing.map((line) => renderMissingLine(line))}
          </div>
        ) : null}
      </Card>

      {comparison.duplicateLineNumbers.length > 0 ? (
        <StatusBanner tone="danger">
          Lines {comparison.duplicateLineNumbers.join(", ")} match the same
          quotation line. Correct one of the matches before saving.
        </StatusBanner>
      ) : null}

      <PurchaseOrderTotals
        totals={evaluation.totals}
        currency={currency}
        ppnBps={ppnBpsOverride ?? state.ppnBps}
        printedTotals={{
          subtotalMinor: source.PrintedSubtotalMinor,
          discountMinor: source.PrintedDiscountMinor,
          ppnMinor: source.PrintedPpnMinor,
          grandTotalMinor: source.PrintedGrandTotalMinor,
        }}
        sourceRevision={source.RevisionNumber}
      />

      <Card className="p-4">
        <SectionHeading title="Totals check" hint="Reference only" />
        <div className="mt-2 grid gap-1 text-small text-ink-700">
          <p className="flex flex-wrap items-baseline justify-between gap-2">
            <span>Quotation printed total</span>
            <span className="tnum whitespace-nowrap font-medium text-ink-900">
              {formatMoney(currency, source.PrintedGrandTotalMinor)}
            </span>
          </p>
          <p className="flex flex-wrap items-baseline justify-between gap-2">
            <span>This purchase order</span>
            <span className="tnum whitespace-nowrap font-medium text-ink-900">
              {evaluation.totals === null
                ? "-"
                : formatMoney(currency, evaluation.totals.grandTotalMinor)}
            </span>
          </p>
          <p className="flex flex-wrap items-baseline justify-between gap-2">
            <span>Difference to the printed document</span>
            <span className="tnum whitespace-nowrap font-medium text-ink-900">
              {evaluation.printedDifferenceMinor === null
                ? "-"
                : formatMoney(currency, evaluation.printedDifferenceMinor)}
            </span>
          </p>
        </div>
        <p className="mt-2 text-caption text-ink-500">
          The saved total is calculated from this purchase order's own lines,
          row discounts and PPN. The quotation's printed total stays here as
          document evidence, not as a target: an accepted price difference or
          an extra line is explained by the choices above and the
          acknowledgements. The whole-order discount and signed adjustment are
          retired, so the PO never invents a figure to force the printed total.
        </p>
        {repairing ? null : documentState === "attached" ? (
          <p className="mt-1 text-caption text-ink-500">
            The customer PO PDF is attached and stays with this record. This
            save does not change it.
          </p>
        ) : (
          <p className="mt-1 text-caption text-ink-500">
            No customer PO PDF is attached. The final confirmation after this
            review records that deliberately.
          </p>
        )}
      </Card>

      {evaluation.blockers.length > 0 ? (
        <StatusBanner tone="danger">
          <span className="block font-medium">
            Resolve before saving:
          </span>
          <ul className="mt-1 list-disc pl-5">
            {evaluation.blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </StatusBanner>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
        <Button
          aria-label={repairing ? "Back without repairing" : "Back to entry"}
          onClick={onBack}
        >
          {repairing ? "Back without repairing" : "Back to entry"}
        </Button>
        <Button
          variant="primary"
          aria-label={repairing ? "Continue to repair" : "Continue final save"}
          disabled={!evaluation.canContinue || busy || blocked}
          onClick={onContinue}
        >
          {repairing ? "Continue to repair" : "Continue"}
        </Button>
      </div>
    </div>
  );
}

export interface PurchaseOrderFinalConfirmationViewProps {
  review: PurchaseOrderReviewDTO;
  evaluation: ReturnType<typeof evaluateReview>;
  payload: PurchaseOrderUpdateInput;
  currency: CurrencyInfo;
  documentConfirmed: boolean;
  onToggleDocumentConfirmed: () => void;
  assignConfirmation: boolean;
  onToggleAssignConfirmation: () => void;
  onBack: () => void;
  onFinalSave: () => void;
  saving: boolean;
  error: string | null;
  lateValidity?: LateValidityWarning | null;
  lateValidityAccepted?: boolean;
  lateValidityNote?: string;
  onLateValidityNoteChange?: (value: string) => void;
  onAcceptPastValidity?: () => void;
}

export function PurchaseOrderFinalConfirmationView({
  review,
  evaluation,
  payload,
  currency,
  documentConfirmed,
  onToggleDocumentConfirmed,
  assignConfirmation,
  onToggleAssignConfirmation,
  onBack,
  onFinalSave,
  saving,
  error,
  lateValidity = null,
  lateValidityAccepted = false,
  lateValidityNote = "",
  onLateValidityNoteChange,
  onAcceptPastValidity,
}: PurchaseOrderFinalConfirmationViewProps) {
  const { Order: order, DocumentState: documentState } = review;
  const noDocument = documentState !== "attached";
  const ready = !saving && (!noDocument || documentConfirmed);
  const needsLateAcceptance = lateValidity !== null && !lateValidityAccepted;
  const lateNoteError = needsLateAcceptance
    ? lateValidityNoteError(lateValidityNote)
    : null;
  const errorRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (error !== null) errorRef.current?.focus();
  }, [error]);
  return (
    <div className="animate-step-in flex flex-col gap-5">
      <div>
        <SectionHeading title="Final save" hint="One-way: a saved record is read-only" />
        <p className="mt-1 max-w-3xl text-body text-ink-500">
          Saving marks this purchase order as finalized entry data for later
          documents. It is not a business approval. The details below are the
          values this save will store.
        </p>
      </div>

      <Card className="p-4">
        <dl className="grid gap-2 text-small sm:grid-cols-2">
          <div>
            <dt className="text-caption text-ink-500">Customer PO number</dt>
            <dd className="tnum font-medium text-ink-900">{payload.PONumber}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Confirmation number</dt>
            <dd className="tnum font-medium text-ink-900">
              {assignConfirmation ? "Assigned when saved" : "Not assigned"}
            </dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Customer</dt>
            <dd className="font-medium text-ink-900">{order.CustomerName}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Quotation</dt>
            <dd className="tnum font-medium text-ink-900">
              {order.QuoteNumber} · revision {order.SourceRevision}
            </dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Customer PO date</dt>
            <dd className="tnum font-medium text-ink-900">{payload.PODate || "-"}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Received date</dt>
            <dd className="tnum font-medium text-ink-900">{payload.ReceivedDate}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Requested delivery</dt>
            <dd className="tnum font-medium text-ink-900">
              {payload.RequestedDeliveryDate || "-"}
            </dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Business category</dt>
            <dd className="font-medium text-ink-900">
              {purchaseOrderBusinessCategoryLabel(payload.BusinessCategory)}
            </dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Payment terms</dt>
            <dd className="font-medium text-ink-900">{payload.PaymentTerms || "-"}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Incoterms</dt>
            <dd className="font-medium text-ink-900">{payload.Incoterms || "-"}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Lines</dt>
            <dd className="tnum font-medium text-ink-900">{payload.Items.length}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Total</dt>
            <dd className="tnum font-medium text-ink-900">
              {evaluation.totals === null
                ? "-"
                : formatMoney(currency, evaluation.totals.grandTotalMinor)}
            </dd>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Currency</dt>
            <dd className="font-medium text-ink-900">{currency.code}</dd>
          </div>
        </dl>
      </Card>

      <Card className="border-accent-200 bg-accent-50/40 p-4">
        <SectionHeading title="Customer PO PDF" hint="Evidence for this record" />
        {noDocument ? (
          <label className="mt-2 flex items-start gap-2 text-small text-ink-800">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-accent-700"
              aria-label="Confirm saving without the customer PDF"
              checked={documentConfirmed}
              onChange={onToggleDocumentConfirmed}
            />
            <span>
              I confirm this purchase order is saved without its customer PO PDF.
              You can attach it later from the saved record, without creating a
              correction; this confirmation records that the missing evidence is
              deliberate rather than silent.
            </span>
          </label>
        ) : (
          <p className="mt-2 text-small text-ink-700">
            The attached customer PO PDF stays with this record.
          </p>
        )}
      </Card>

      <PurchaseOrderCustomerView
        header={customerPOHeaderOf({ ...order, ...payload })}
        lines={evaluation.applied.lines}
        aggregateGroups={evaluation.applied.aggregateGroups}
        totals={evaluation.totals}
        totalsError={evaluation.calculationError}
        currency={currency}
      />

      <Card className="p-4">
        <SectionHeading title="Confirmation number" hint="Optional" />
        <label className="mt-2 flex items-start gap-2 text-small text-ink-800">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-accent-700"
            aria-label="Assign confirmation number"
            checked={assignConfirmation}
            onChange={onToggleAssignConfirmation}
          />
          <span>
            Assign a confirmation number when this purchase order is saved.
          </span>
        </label>
        <p className="mt-2 text-caption text-ink-500">
          This number is a reference for manual submission to the customer
          system. Vera does not submit it, and this record is not marked as
          submitted. Leave the option unchecked when the customer does not
          require one: an unassigned record consumes no number and shows “Not
          assigned”.
        </p>
      </Card>

      {lateValidity !== null ? (
        <StatusBanner tone="warning">
          {lateValidityAccepted ? (
            <p>
              <span className="font-medium">
                {acceptedLateValidityLabel(lateValidity.daysPastValidity)}
              </span>
              {lateValidityNote.trim() !== "" ? ` — ${lateValidityNote.trim()}` : ""}
            </p>
          ) : (
            <div className="grid gap-2">
              <p className="font-medium">
                {lateValidityBannerCopy(lateValidity, payload.ReceivedDate)}
              </p>
              <label className="grid gap-1">
                <span className="text-small font-medium">Late validity note</span>
                <textarea
                  aria-label="Late validity note"
                  className={`${fieldClass} min-h-16 resize-y`}
                  maxLength={MAX_LATE_VALIDITY_NOTE_LENGTH}
                  value={lateValidityNote}
                  onChange={(event) =>
                    onLateValidityNoteChange?.(event.target.value)
                  }
                />
              </label>
              {lateNoteError !== null ? (
                <p role="alert" className="text-caption text-danger-600">
                  {lateNoteError}
                </p>
              ) : null}
            </div>
          )}
        </StatusBanner>
      ) : null}

      {error !== null ? (
        <div
          ref={errorRef}
          tabIndex={-1}
          data-testid="final-save-error"
          className="rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-danger-500/40"
        >
          <StatusBanner tone="danger">{error}</StatusBanner>
        </div>
      ) : null}

      {saving ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-accent-200 bg-accent-50/50 px-4 py-3 text-small text-accent-800"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Saving purchase order…</span>
            <span
              aria-hidden="true"
              className="relative h-0.5 w-32 overflow-hidden rounded-full bg-accent-100 motion-reduce:bg-accent-500/40"
            >
              <span className="absolute inset-y-0 left-0 w-1/2 animate-final-save-sweep rounded-full bg-accent-500 motion-reduce:hidden" />
            </span>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
        <Button aria-label="Back to editor" onClick={onBack} disabled={saving}>
          Back
        </Button>
        {needsLateAcceptance ? (
          <Button
            variant="primary"
            aria-label="Accept past validity & finalize"
            disabled={!ready || lateNoteError !== null}
            onClick={onAcceptPastValidity}
            busy={saving}
          >
            {saving ? "Saving…" : "Accept past validity & finalize"}
          </Button>
        ) : (
          <Button
            variant="primary"
            aria-label="Final save"
            disabled={!ready}
            onClick={onFinalSave}
            busy={saving}
          >
            {saving ? "Saving…" : "Final save"}
          </Button>
        )}
      </div>
    </div>
  );
}

export interface PurchaseOrderSavedViewProps {
  order: PurchaseOrderDTO;
  currency: CurrencyInfo;
  onBack: () => void;
  onCorrect?: () => void;
  canRepairSource?: boolean;
  onRepairSource?: () => void;
  onAssigned?: (order: PurchaseOrderDTO) => void;
  documentInitialState?: PurchaseOrderDocumentStateDTO | null;
  onDocumentStateChange?: (state: PurchaseOrderDocumentStateDTO) => void;
  historyInitial?: PurchaseOrderHistoryEntry[] | null;
  historyInitialError?: string | null;
  reconciliationInitial?: ReconciliationHistoryInput | null;
  reconciliationInitialError?: string | null;
  reconciliationInitialSelection?: number | null;
  reconciliationTransport?: ReconciliationHistoryTransport;
  actorId?: number;
  actorName?: string;
  onReload?: () => void;
  repairReturn?: RepairReturn | null;
  onRepairReturnHandled?: () => void;
}

export type RepairReturn =
  | { kind: "repaired"; revision: number }
  | { kind: "cancelled" };

function SavedDescriptionLines({ lines }: { lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <ul className="mt-1 space-y-0.5 text-caption text-ink-500">
      {lines.map((line, index) => (
        <li key={index} className="flex gap-1.5">
          <span aria-hidden="true" className="text-ink-300">·</span>
          <span>{line || "-"}</span>
        </li>
      ))}
    </ul>
  );
}

export function PurchaseOrderSavedView({
  order,
  currency,
  onBack,
  onCorrect,
  canRepairSource = false,
  onRepairSource,
  onAssigned,
  documentInitialState,
  onDocumentStateChange,
  historyInitial,
  historyInitialError = null,
  reconciliationInitial,
  reconciliationInitialError = null,
  reconciliationInitialSelection,
  reconciliationTransport,
  actorId,
  actorName,
  onReload,
  repairReturn = null,
  onRepairReturnHandled,
}: PurchaseOrderSavedViewProps) {
  const [assignedOrder, setAssignedOrder] = useState<PurchaseOrderDTO | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [history, setHistory] = useState<PurchaseOrderHistoryEntry[]>(
    historyInitial ?? []
  );
  const [historyLoading, setHistoryLoading] = useState(historyInitial == null);
  const [historyError, setHistoryError] = useState<string | null>(historyInitialError);
  const current =
    assignedOrder !== null && assignedOrder.Version >= order.Version
      ? assignedOrder
      : order;
  const confirmationNumber = confirmationNumberOf(current);
  const canAssign = canAssignConfirmationNumber(current);
  const lateValidityDays = current.LateValidityDaysPast;
  const lateValidityNoteText = (current.LateValidityNote ?? "").trim();
  const lateValidityLabel =
    lateValidityDays == null
      ? ""
      : `Accepted past validity (+${lateValidityDays}d)${
          lateValidityNoteText !== "" ? ` — ${lateValidityNoteText}` : ""
        }`;
  const [documentKnown, setDocumentKnown] = useState(documentInitialState != null);
  const [documentAttached, setDocumentAttached] = useState(
    documentInitialState?.Document != null
  );
  const pdfStatus: "pending" | "attached" | null = documentAttached
    ? "attached"
    : documentKnown || current.PdfAbsentConfirmed === true
      ? "pending"
      : null;
  const documentStateChanged = (next: PurchaseOrderDocumentStateDTO) => {
    setDocumentKnown(true);
    setDocumentAttached(next.Document != null);
    onDocumentStateChange?.(next);
  };
  const state = initialPurchaseOrderEditorState(order, currency);
  const savedGroups = groupPurchaseOrderLines(state.lines);
  const savedNetByKey = new Map<number, number>();
  state.lines.forEach((line, index) => {
    savedNetByKey.set(line.key, current.Items[index]?.NetMinor ?? 0);
  });
  const savedMatch = (line: PurchaseOrderLine): string =>
    line.quotationItemNo === null
      ? "Extra line"
      : `Quotation ${line.quotationItemNo}${
          line.quotationSubNo === null ? "" : `.${line.quotationSubNo}`
        }`;
  const reconciliation = useSavedReconciliation({
    orderId: order.ID,
    orderVersion: current.Version,
    initial: reconciliationInitial,
    initialError: reconciliationInitialError,
    initialSelection: reconciliationInitialSelection,
    transport: reconciliationTransport,
  });
  const [sheetOpen, setSheetOpen] = useState(false);
  const savedTriggerRef = useRef<HTMLButtonElement | null>(null);
  const savedHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const repairActionRef = useRef<HTMLButtonElement | null>(null);
  const initialRepairReturn = useRef(repairReturn);
  useEffect(() => {
    if (initialRepairReturn.current == null) savedHeadingRef.current?.focus();
  }, []);
  const handledRepairReturn = useRef<RepairReturn | null>(null);
  const actorNameFor = (id: number): string | null =>
    actorId !== undefined &&
    id === actorId &&
    actorName !== undefined &&
    actorName !== ""
      ? actorName
      : null;
  const closeSheet = () => {
    setSheetOpen(false);
    savedTriggerRef.current?.focus();
  };
  useEffect(() => {
    if (!sheetOpen) return;
    document.getElementById("saved-sheet-pane-heading")?.focus();
  }, [sheetOpen]);
  useEffect(() => {
    if (repairReturn === null || handledRepairReturn.current === repairReturn) return;
    handledRepairReturn.current = repairReturn;
    if (repairReturn.kind === "repaired") {
      const small =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(max-width: 1023px)").matches;
      const heading = small ? null : document.getElementById("saved-rail-pane-heading");
      (heading ?? savedTriggerRef.current)?.focus();
      reconciliation.announce(
        `Source repaired. Showing saved session revision ${repairReturn.revision}.`
      );
    } else {
      repairActionRef.current?.focus();
    }
    onRepairReturnHandled?.();
  }, [repairReturn, onRepairReturnHandled, reconciliation.announce]);

  useEffect(() => {
    if (historyInitial !== undefined && historyInitial !== null) {
      setHistory(historyInitial);
      setHistoryLoading(false);
      setHistoryError(historyInitialError);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    GetPurchaseOrderHistory(order.ID)
      .then((entries) => {
        if (cancelled) return;
        setHistory(entries ?? []);
        setHistoryError(null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setHistory([]);
        setHistoryError(errorMessage(error, "The purchase order history could not be loaded."));
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [order.ID, order.Version]);
  let gross = 0n;
  let rowDiscount = 0n;
  for (const item of order.Items) {
    gross += BigInt(item.GrossMinor);
    rowDiscount += BigInt(item.DiscountMinor);
  }
  const safe = (value: bigint): number | null =>
    value >= 0n && value <= BigInt(MAX_EXACT_MINOR) ? Number(value) : null;
  const totals = {
    grossMinor: safe(gross),
    rowDiscountMinor: safe(rowDiscount),
    subtotalMinor: order.SubtotalMinor,
    discountMinor: 0,
    afterDiscountMinor: order.SubtotalMinor,
    ppnMinor: order.PpnMinor,
    grandTotalMinor: order.GrandTotalMinor,
  };

  const assignConfirmation = async () => {
    setAssigning(true);
    setAssignError(null);
    setCopyStatus(null);
    try {
      const assigned = await AssignPurchaseOrderConfirmationNumber(current.ID);
      setAssignedOrder(assigned);
      onAssigned?.(assigned);
    } catch (error) {
      setAssignError(errorMessage(error, "The confirmation number could not be assigned."));
    } finally {
      setAssigning(false);
    }
  };

  const copyConfirmation = async () => {
    if (confirmationNumber === "") return;
    setCopyStatus(null);
    try {
      await navigator.clipboard.writeText(confirmationNumber);
      setCopyStatus("Confirmation number copied.");
    } catch {
      setCopyStatus(
        "The confirmation number could not be copied. Select it and copy it manually."
      );
    }
  };

  return (
    <div className="animate-step-in flex flex-col gap-5">
      <div className="hidden lg:block">
        <a
          href="#saved-rail-pane-heading"
          className="sr-only focus-visible:not-sr-only focus-visible:inline-flex focus-visible:rounded-lg focus-visible:bg-ink-900 focus-visible:px-4 focus-visible:py-2.5 focus-visible:text-small focus-visible:font-medium focus-visible:text-white"
        >
          Skip to reconciliation
        </a>
      </div>
      <SavedReconciliationTrigger
        ref={savedTriggerRef}
        status={reconciliation.status}
        resolvedCount={reconciliation.counts.resolved}
        open={sheetOpen}
        onOpen={() => setSheetOpen(true)}
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="@container flex min-w-0 flex-col gap-5" inert={sheetOpen ? true : undefined}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <SectionHeading title="Purchase Order" hint={`Saved record ${order.ID}`} />
              <h1
                ref={savedHeadingRef}
                tabIndex={-1}
                className="tnum text-display font-semibold text-ink-950 focus-visible:outline-hidden"
              >
                {order.PONumber}
              </h1>
              <p className="mt-1 text-body text-ink-500">
                {order.CustomerName} · {sourceReferenceLabel(current)} ·{" "}
                {order.Currency.toUpperCase()}
              </p>
            </div>
            <div className="flex flex-col gap-1.5 sm:items-end">
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                <Badge tone="success">Saved</Badge>
                {pdfStatus !== null ? (
                  <Badge tone={pdfStatus === "attached" ? "success" : "accent"}>
                    {pdfStatus === "attached" ? "PDF attached" : "PDF pending"}
                  </Badge>
                ) : null}
                {lateValidityDays != null ? (
                  <span title={lateValidityLabel} aria-label={lateValidityLabel}>
                    <Badge tone="warning">
                      {`Accepted past validity (+${lateValidityDays}d)`}
                    </Badge>
                  </span>
                ) : null}
                {current.SourceMissing ? (
                  <Badge tone="danger">Source missing</Badge>
                ) : null}
                {onCorrect !== undefined && !current.SourceMissing ? (
                  <Button size="sm" aria-label="Correct values" onClick={onCorrect}>
                    Correct values
                  </Button>
                ) : null}
                {canRepairSource && onRepairSource !== undefined ? (
                  <Button
                    ref={repairActionRef}
                    size="sm"
                    aria-label={sourceRepairActionLabel(current)}
                    onClick={onRepairSource}
                  >
                    {sourceRepairActionLabel(current)}
                  </Button>
                ) : null}
              </div>
              {onCorrect !== undefined && !current.SourceMissing ? (
                <p className="max-w-xs text-caption text-ink-500 sm:text-right">
                  Correct values edits PO values only. Attaching, replacing or
                  removing the customer PO PDF does not need a correction.
                </p>
              ) : null}
            </div>
          </div>

          <StatusBanner tone="info">
            Finalized entry data for later documents. This is not a business
            approval.
          </StatusBanner>
          {current.SourceMissing ? (
            <>
              <StatusBanner tone="danger">
                <span className="font-medium">Source missing. </span>
                The quotation this purchase order followed was permanently deleted.
                The purchase order, its recorded values and its customer PO PDF are
                kept. No new Delivery Order or Invoice can be created from this
                purchase order until the source is linked. This release does not
                create Delivery Orders or Invoices.
              </StatusBanner>
              <p className="text-caption text-ink-500">
                {canRepairSource
                  ? "Link a quotation to repair the source; the values above stay the starting point and the difference review is repeated."
                  : "An administrator can link a quotation to repair the source."}
              </p>
            </>
          ) : null}
          <StatusBanner tone="info">
            Corrections and the customer PO PDF are separate. A correction needs
            a reason and keeps the values it replaces in the correction history;
            only a correction changes a PO value. The customer PO PDF keeps its
            own versions: attach, replace or remove it beside the confirmation
            number and no correction is created. The customer, quotation link,
            currency and confirmation number stay protected. An admin can repair
            a wrong source link; that repeats the difference review and is
            recorded with the old and new source.
          </StatusBanner>

          <div
            data-testid="saved-top-row"
            className="grid gap-3 @min-[720px]:grid-cols-2 @min-[720px]:items-start"
          >
            <Card className="p-4">
              <SectionHeading title="Confirmation number" hint="Customer-system reference" />
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span
                  className={
                    confirmationNumber === ""
                      ? "text-small text-ink-600"
                      : "tnum whitespace-nowrap text-h2 font-semibold text-ink-950"
                  }
                >
                  {confirmationNumberLabel(current)}
                </span>
                {confirmationNumber !== "" ? (
                  <Button
                    size="sm"
                    aria-label="Copy confirmation number"
                    onClick={() => void copyConfirmation()}
                  >
                    Copy
                  </Button>
                ) : canAssign ? (
                  <Button
                    size="sm"
                    variant="primary"
                    aria-label="Assign confirmation number"
                    busy={assigning}
                    onClick={() => void assignConfirmation()}
                  >
                    {assigning ? "Assigning…" : "Assign confirmation number"}
                  </Button>
                ) : null}
              </div>
              <p className="mt-2 text-caption text-ink-500">
                This number is a reference for manual submission to the customer
                system. Vera does not submit it, and this record is not marked as
                submitted. Send it to the customer with the customer PO PDF:
                attach or replace that PDF beside this number, and no correction
                is created. Once assigned, the number is fixed: it cannot be
                edited, cleared or regenerated.
              </p>
              {current.ConfirmationWarn ? (
                <div className="mt-2">
                  <StatusBanner tone="info">
                    <span className="font-medium">Confirmation sequence warning: </span>
                    this customer's cycle has reached the 8,000 warning threshold.
                    Numbers keep issuing; past 9,999 the sequence widens to five
                    digits instead of wrapping.
                  </StatusBanner>
                </div>
              ) : null}
              {copyStatus !== null ? (
                <p role="status" className="mt-2 text-caption text-ink-600">
                  {copyStatus}
                </p>
              ) : null}
              {assignError !== null ? (
                <div className="mt-2">
                  <StatusBanner tone="danger">{assignError}</StatusBanner>
                </div>
              ) : null}
            </Card>

            <PurchaseOrderDocumentPanel
              purchaseOrderId={order.ID}
              initialState={documentInitialState}
              absenceConfirmed={order.PdfAbsentConfirmed === true}
              savedRecord
              onStateChange={documentStateChanged}
            />
          </div>

          <Card className="p-4">
            <SectionHeading title="Recorded details" hint="Snapshots kept as entered" />
            <dl className="mt-2 grid gap-3 text-small sm:grid-cols-2">
              <div>
                <dt className="text-caption text-ink-500">Customer</dt>
                <dd className="text-ink-900">{order.CustomerName}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-500">Customer PO date</dt>
                <dd className="tnum text-ink-900">{order.PODate ?? "-"}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-500">Received date</dt>
                <dd className="tnum text-ink-900">{order.ReceivedDate}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-500">Requested delivery</dt>
                <dd className="tnum text-ink-900">{order.RequestedDeliveryDate ?? "-"}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-500">Payment terms</dt>
                <dd className="text-ink-900">{order.PaymentTerms || "-"}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-500">Business category</dt>
                <dd className="text-ink-900">
                  {purchaseOrderBusinessCategoryLabel(order.BusinessCategory)}
                </dd>
              </div>
              <div>
                <dt className="text-caption text-ink-500">Incoterms</dt>
                <dd className="text-ink-900">{order.Incoterms || "-"}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-500">Billing address</dt>
                <dd className="text-ink-900">{order.BillingAddress || "-"}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-500">Delivery address</dt>
                <dd className="text-ink-900">{order.DeliveryAddress || "-"}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-500">Contact</dt>
                <dd className="text-ink-900">
                  {[order.ContactEmail, order.ContactPhone].filter((value) => value !== "").join(" · ") || "-"}
                </dd>
              </div>
              <div>
                <dt className="text-caption text-ink-500">Ship-to code</dt>
                <dd className="text-ink-900">{order.ShipToCode || "-"}</dd>
              </div>
              {lateValidityDays != null ? (
                <div>
                  <dt className="text-caption text-ink-500">Accepted past validity</dt>
                  <dd className="text-ink-900">
                    {`+${lateValidityDays}d`}
                    {current.LateValidityValidUntil
                      ? ` · validity ${current.LateValidityValidUntil}`
                      : ""}
                    {current.LateValidityReceivedDate
                      ? ` · received ${current.LateValidityReceivedDate}`
                      : ""}
                    {lateValidityNoteText !== ""
                      ? ` · ${lateValidityNoteText}`
                      : ""}
                  </dd>
                </div>
              ) : null}
            </dl>
          </Card>

          
          <Card className="overflow-hidden">
            <ul className="divide-y divide-rule @min-[720px]:hidden">
              {savedGroups.map((group, groupIndex) => {
                const groupNet = group.lines.reduce(
                  (sum, line) => sum + (savedNetByKey.get(line.key) ?? 0),
                  0
                );
                if (group.groupKey === "") {
                  const line = group.lines[0];
                  if (line === undefined) return null;
                  return (
                    <li key={group.key} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-small font-medium text-ink-900">
                            {line.description || "-"}
                          </p>
                          <p className="mt-0.5 text-caption text-ink-500">
                            Line {groupIndex + 1} · {savedMatch(line)}
                          </p>
                          <SavedDescriptionLines lines={line.descriptionLines} />
                        </div>
                        <span className="tnum shrink-0 text-small font-medium text-ink-900">
                          {formatMoney(currency, groupNet)}
                        </span>
                      </div>
                      <dl className="mt-2 grid grid-cols-3 gap-2 text-caption">
                        <div className="min-w-0">
                          <dt className="text-ink-500">Quantity</dt>
                          <dd className="tnum truncate text-ink-700">{line.quantity}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-ink-500">Unit price</dt>
                          <dd className="tnum truncate text-ink-700">{line.unitPrice}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-ink-500">Discount</dt>
                          <dd className="tnum truncate text-ink-700">
                            {line.discountEnabled ? `${line.discountPercent}%` : "-"}
                          </dd>
                        </div>
                      </dl>
                    </li>
                  );
                }
                return (
                  <li key={group.key} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-small font-semibold text-ink-900">
                          {effectiveParentDescription(group)}
                        </p>
                        <p className="mt-0.5 text-caption text-ink-500">
                          Line {groupIndex + 1} ·{" "}
                          {group.lines.length} sub-item
                          {group.lines.length === 1 ? "" : "s"}
                        </p>
                      </div>
                      <span className="tnum shrink-0 text-small font-semibold text-ink-900">
                        {formatMoney(currency, groupNet)}
                      </span>
                    </div>
                    <ul className="mt-2 space-y-2 border-l border-rule pl-3">
                      {group.lines.map((line, subIndex) => (
                        <li key={line.key}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-small text-ink-900">
                                <span className="tnum mr-1 text-caption text-ink-400">
                                  {groupIndex + 1}.{subIndex + 1}
                                </span>
                                {line.description || "-"}
                              </p>
                              <p className="mt-0.5 text-caption text-ink-500">
                                {savedMatch(line)}
                              </p>
                              <SavedDescriptionLines lines={line.descriptionLines} />
                            </div>
                            <span className="tnum shrink-0 text-small font-medium text-ink-900">
                              {formatMoney(currency, savedNetByKey.get(line.key) ?? 0)}
                            </span>
                          </div>
                          <dl className="mt-2 grid grid-cols-3 gap-2 text-caption">
                            <div className="min-w-0">
                              <dt className="text-ink-500">Quantity</dt>
                              <dd className="tnum truncate text-ink-700">{line.quantity}</dd>
                            </div>
                            <div className="min-w-0">
                              <dt className="text-ink-500">Unit price</dt>
                              <dd className="tnum truncate text-ink-700">{line.unitPrice}</dd>
                            </div>
                            <div className="min-w-0">
                              <dt className="text-ink-500">Discount</dt>
                              <dd className="tnum truncate text-ink-700">
                                {line.discountEnabled ? `${line.discountPercent}%` : "-"}
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
            <div className="hidden @min-[720px]:block">
              <table className="w-full text-left text-body">
                <caption className="sr-only">Saved purchase order lines</caption>
                <thead>
                  <tr className="border-b border-rule bg-paper-subtle text-micro uppercase tracking-[0.1em] text-ink-500">
                    <th className="px-4 py-3 font-medium">Line</th>
                    <th className="px-4 py-3 font-medium">Description</th>
                    <th className="px-4 py-3 font-medium">Match</th>
                    <th className="px-4 py-3 text-right font-medium">Quantity</th>
                    <th className="px-4 py-3 text-right font-medium">Unit price</th>
                    <th className="px-4 py-3 text-right font-medium">Discount</th>
                    <th className="px-4 py-3 text-right font-medium">Line total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {savedGroups.map((group, groupIndex) => {
                    const groupNet = group.lines.reduce(
                      (sum, line) => sum + (savedNetByKey.get(line.key) ?? 0),
                      0
                    );
                    if (group.groupKey === "") {
                      const line = group.lines[0];
                      if (line === undefined) return null;
                      return (
                        <tr key={group.key}>
                          <td className="tnum px-4 py-3 align-middle text-ink-700">
                            {groupIndex + 1}
                          </td>
                          <td className="px-4 py-3 align-middle text-ink-900">
                            {line.description || "-"}
                            <SavedDescriptionLines lines={line.descriptionLines} />
                          </td>
                          <td className="px-4 py-3 align-middle text-ink-700">
                            {savedMatch(line)}
                          </td>
                          <td className="tnum px-4 py-3 text-right align-middle text-ink-700">
                            {line.quantity}
                          </td>
                          <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-ink-700">
                            {line.unitPrice}
                          </td>
                          <td className="tnum px-4 py-3 text-right align-middle text-ink-700">
                            {line.discountEnabled ? `${line.discountPercent}%` : "-"}
                          </td>
                          <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-ink-900">
                            {formatMoney(currency, groupNet)}
                          </td>
                        </tr>
                      );
                    }
                    return (
                      <Fragment key={group.key}>
                        <tr className="bg-paper-subtle/40">
                          <td className="tnum px-4 py-3 align-middle font-medium text-ink-800">
                            {groupIndex + 1}
                          </td>
                          <td className="px-4 py-3 align-middle text-ink-950">
                            <span className="text-small font-semibold">
                              {effectiveParentDescription(group)}
                            </span>
                            <span className="ml-2 text-caption text-ink-500">
                              {group.lines.length} sub-item
                              {group.lines.length === 1 ? "" : "s"}
                            </span>
                          </td>
                          <td className="px-4 py-3 align-middle text-ink-600">
                            {group.lines[0]?.quotationItemNo != null
                              ? `Quotation ${group.lines[0].quotationItemNo}`
                              : "Split line"}
                          </td>
                          <td className="px-4 py-3 text-right align-middle text-ink-400">-</td>
                          <td className="px-4 py-3 text-right align-middle text-ink-400">-</td>
                          <td className="px-4 py-3 text-right align-middle text-ink-400">-</td>
                          <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle font-semibold text-ink-900">
                            {formatMoney(currency, groupNet)}
                          </td>
                        </tr>
                        {group.lines.map((line, subIndex) => (
                          <tr key={line.key}>
                            <td className="tnum px-4 py-3 pl-8 align-middle text-ink-600">
                              {groupIndex + 1}.{subIndex + 1}
                            </td>
                            <td className="px-4 py-3 align-middle text-ink-900">
                              {line.description || "-"}
                              <SavedDescriptionLines lines={line.descriptionLines} />
                            </td>
                            <td className="px-4 py-3 align-middle text-ink-700">
                              {savedMatch(line)}
                            </td>
                            <td className="tnum px-4 py-3 text-right align-middle text-ink-700">
                              {line.quantity}
                            </td>
                            <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-ink-700">
                              {line.unitPrice}
                            </td>
                            <td className="tnum px-4 py-3 text-right align-middle text-ink-700">
                              {line.discountEnabled ? `${line.discountPercent}%` : "-"}
                            </td>
                            <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-ink-900">
                              {formatMoney(currency, savedNetByKey.get(line.key) ?? 0)}
                            </td>
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <PurchaseOrderCustomerView
            header={customerPOHeaderOf(order)}
            lines={state.lines}
            aggregateGroups={state.aggregateGroups}
            totals={totals}
            currency={currency}
          />

          <PurchaseOrderTotals
            totals={totals}
            currency={currency}
            ppnBps={order.PpnBps}
            printedTotals={state.printedTotals}
            sourceRevision={order.SourceRevision}
          />

          <PurchaseOrderHistoryPanel
            entries={history}
            currency={currency}
            loading={historyLoading}
            error={historyError}
          />

          <div className="border-t border-rule pt-4">
            <Button aria-label="Back to archive" onClick={onBack}>
              Back to archive
            </Button>
          </div>
        </div>
        <aside
          aria-label="Reconciliation"
          className="animate-rail-in hidden min-h-0 lg:sticky lg:top-[88px] lg:flex lg:max-h-[calc(100dvh-112px)] lg:flex-col"
        >
          <SavedReconciliationPanel
            idPrefix="saved-rail"
            state={reconciliation}
            order={current}
            history={history}
            currency={currency}
            actorNameFor={actorNameFor}
            onReload={onReload}
            takesFocus={!sheetOpen}
            fillHeight
          />
        </aside>
      </div>
      {sheetOpen ? (
        <div
          role="region"
          aria-label="Reconciliation"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeSheet();
            }
          }}
          className="animate-sheet-in fixed inset-x-0 bottom-0 top-[var(--shell-header-h,64px)] z-20 flex flex-col gap-3 overflow-y-auto border-t border-rule bg-paper px-5 pb-8 pt-4 lg:hidden"
        >
          <SavedReconciliationPanel
            idPrefix="saved-sheet"
            state={reconciliation}
            order={current}
            history={history}
            currency={currency}
            actorNameFor={actorNameFor}
            onReload={onReload}
            headerActions={
              <button
                type="button"
                aria-label="Close reconciliation"
                onClick={closeSheet}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-rule-strong bg-white px-3.5 text-small font-medium text-ink-700 transition-colors duration-150 hover:border-ink-300 hover:text-ink-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
              >
                Close
              </button>
            }
          />
        </div>
      ) : null}
      <div role="status" aria-live="polite" className="sr-only">
        {reconciliation.announcement}
      </div>
    </div>
  );
}
