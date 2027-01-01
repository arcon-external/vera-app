import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { KeyboardEvent, RefObject } from "react";
import { errorMessage } from "../errors";
import { draftLinkRefusalMessage, type PurchaseOrderLinkTaxPrompt } from "../poDraftLink";
import {
  canContinue,
  draftOf,
  initialPOSourceSelectorState,
  poSourceQueryDelay,
  poSourceSelectorReducer,
  quotationBlocked,
  selectionOf,
  tabStopIndex,
  visibleRows,
} from "../poSelector";
import type {
  POSourceActivePO,
  POSourceAvailability,
  POSourcePage,
  POSourceQuery,
  POSourceRevision,
  POSourceSelection,
  POSourceSelectionItem,
  POSourceSelectorAction,
  POSourceSelectorMode,
  POSourceSelectorState,
  POSourceValidation,
  QuotationBlockOptions,
} from "../poSelector";
import type { CurrencyInfo } from "../format";
import { Button } from "./ui";
import { SearchEmptyState } from "./search/SearchEmptyState";
import { SearchField } from "./search/SearchField";

export interface POQuotationSelectorProps {
  open: boolean;
  onClose: () => void;
  mode?: POSourceSelectorMode;
  draftReceivedDate?: string;
  excludePOID?: number;
  onConfirm: (
    selection: POSourceSelection,
    items?: POSourceSelectionItem[]
  ) => void | Promise<void>;
  onOpenDraft?: (activePO: POSourceActivePO) => void;
  loadPage: (query: POSourceQuery) => Promise<POSourcePage>;
  loadRevisions: (quotationId: number) => Promise<POSourceRevision[]>;
  validate: (selection: POSourceSelection) => Promise<POSourceValidation>;
  loadAvailability: (
    quotationId: number,
    revision: number
  ) => Promise<POSourceAvailability>;
  currency?: CurrencyInfo;
  tutorial?: boolean;
  taxPrompt?: PurchaseOrderLinkTaxPrompt | null;
}

export interface POQuotationSelectorViewProps {
  state: POSourceSelectorState;
  dispatch: (action: POSourceSelectorAction) => void;
  onClose: () => void;
  onConfirm: () => void;
  mode?: POSourceSelectorMode;
  draftReceivedDate?: string;
  onOpenDraft?: (activePO: POSourceActivePO) => void;
  dialogRef?: RefObject<HTMLDivElement | null>;
  searchRef?: RefObject<HTMLInputElement | null>;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  tutorial?: boolean;
  currency?: CurrencyInfo;
  revisionAvailability?: Readonly<Record<number, POSourceAvailability>>;
  availabilityLoading?: boolean;
  taxPrompt?: PurchaseOrderLinkTaxPrompt | null;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function validationMessage(reason?: string): string {
  if (reason === "quotation_not_found") {
    return "This quotation no longer exists. Go back and choose another source.";
  }
  if (reason === "revision_not_found") {
    return "That revision is no longer available. Go back and choose another revision.";
  }
  return "This source can no longer be used. Go back and choose another.";
}

function issuedDate(issuedAt: string): string {
  return issuedAt.length >= 10 ? issuedAt.slice(0, 10) : issuedAt;
}

export function revisionBlockReason(
  availability: POSourceAvailability | null | undefined,
  quotationClosed = false,
  options: QuotationBlockOptions = {}
): string | null {
  const mode = options.mode ?? "entry";
  if (mode === "repair") {
    return null;
  }
  if (availability?.closed === true || quotationClosed) {
    return "This quotation is closed";
  }
  return null;
}

export function revisionExpiredWarning(
  availability: POSourceAvailability | null | undefined,
  quotationClosed = false,
  options: QuotationBlockOptions = {}
): string | null {
  const mode = options.mode ?? "entry";
  if (mode === "repair") {
    return null;
  }
  if (availability?.closed === true || quotationClosed) {
    return null;
  }
  if (
    options.receivedDate !== undefined &&
    options.receivedDate !== "" &&
    availability?.validUntil != null &&
    options.receivedDate > availability.validUntil
  ) {
    return `Validity date (${availability.validUntil}) is earlier than this draft's received date (${options.receivedDate}).`;
  }
  if (availability?.expiredUnclosed === true) {
    return `Passed validity date${
      availability.validUntil ? ` (${availability.validUntil})` : ""
    }.`;
  }
  return null;
}

export function canLinkRevision(
  state: POSourceSelectorState,
  availability: POSourceAvailability | null | undefined,
  options: {
    availabilityLoading?: boolean;
    quotationClosed?: boolean;
    mode?: POSourceSelectorMode;
    receivedDate?: string;
  } = {}
): boolean {
  if (
    state.step !== 2 ||
    state.selected === null ||
    state.selectedRevision === null ||
    state.revisionsLoading ||
    state.confirming ||
    options.availabilityLoading === true
  ) {
    return false;
  }
  return (
    revisionBlockReason(availability, options.quotationClosed ?? false, {
      mode: options.mode,
      receivedDate: options.receivedDate,
    }) === null
  );
}

function SourceSummary({ state }: { state: POSourceSelectorState }) {
  if (!state.selected) return null;
  return (
    <div className="rounded-lg border border-rule bg-paper-muted px-4 py-3">
      <p className="tnum text-small font-medium text-ink-900">
        {state.selected.quoteNumber}
      </p>
      <p className="text-small text-ink-700">{state.selected.customerName}</p>
      <p className="text-small text-ink-500">{state.selected.subject}</p>
    </div>
  );
}

function StepOne({
  state,
  dispatch,
  onOpenDraft,
  mode = "entry",
  draftReceivedDate,
  tutorial = false,
  searchRef,
}: Pick<
  POQuotationSelectorViewProps,
  "state" | "dispatch" | "onOpenDraft" | "mode" | "draftReceivedDate" | "tutorial"
> & { searchRef?: RefObject<HTMLInputElement | null> }) {
  const rows = visibleRows(state.rows, state.hideUsed);
  return (
    <div className="grid gap-4">
      <div className="sticky -top-5 z-10 -mx-6 -mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-rule bg-white px-6 pb-3 pt-5">
        <SearchField
          size="picker"
          label="Search quotations"
          placeholder="Number, subject, customer, item"
          value={state.search}
          onChange={(search) => dispatch({ type: "searchChanged", search })}
          busy={state.rowsLoading && state.search.trim() !== ""}
          inputRef={searchRef}
          className="min-w-0 flex-1 basis-56 sm:max-w-[24rem]"
        />
        <label className="inline-flex items-center gap-2 text-small text-ink-700">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-rule accent-accent-700"
            checked={state.hideUsed}
            onChange={(event) =>
              dispatch({ type: "hideUsedChanged", hideUsed: event.target.checked })
            }
          />
          Hide expired quotations
        </label>
      </div>

      {state.rowsError !== null ? (
        <p role="alert" className="text-small text-danger-600">
          {state.rowsError}
        </p>
      ) : null}

      {state.rowsLoading && rows.length === 0 ? (
        <p className="py-8 text-center text-small text-ink-500">Loading quotations…</p>
      ) : rows.length === 0 && state.search.trim() === "" ? (
        <p className="py-8 text-center text-small text-ink-500">
          No issued quotations yet.
        </p>
      ) : rows.length === 0 ? (
        <SearchEmptyState
          density="compact"
          noun="issued quotations"
          query={state.search}
          onClearSearch={() => dispatch({ type: "searchChanged", search: "" })}
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((row) => {
            const closed = row.closed;
            const expiredUnclosed = !closed && row.expiredUnclosed;
            const expiredForLink =
              mode === "link" &&
              row.validUntil !== null &&
              draftReceivedDate !== undefined &&
              draftReceivedDate !== "" &&
              draftReceivedDate > row.validUntil;
            const blocked = quotationBlocked(row, {
              mode,
              receivedDate: draftReceivedDate,
            });
            const expiredWarning =
              closed || mode === "repair"
                ? null
                : expiredForLink || (expiredUnclosed && mode === "entry")
                  ? "Passed validity date" +
                    (row.validUntil ? ` (${row.validUntil})` : "") +
                    ". You can still create a PO; you will accept past validity before linking."
                  : null;
            const draft = draftOf(row);
            const reasonId = `po-source-blocked-${row.id}`;
            const badge = closed
              ? "Closed"
              : expiredUnclosed
                ? `Expired${row.validUntil ? ` ${row.validUntil}` : ""}`
                : row.allBought
                  ? "Target met"
                  : row.savedPoCount > 0
                    ? "Partial"
                    : "Open";
            const badgeClass = closed
              ? "text-danger-600"
              : expiredUnclosed
                ? "text-internal-700"
                : row.allBought
                  ? "text-success-700"
                  : "text-accent-700";
            const showFooter =
              blocked ||
              expiredWarning !== null ||
              (draft !== null && onOpenDraft !== undefined);
            const blockedCopy = closed
              ? "This quotation is closed. Reopen it before ordering."
              : "";
            return (
              <li
                key={row.id}
                className={`shrink-0 overflow-hidden rounded-lg border border-rule ${
                  blocked ? "bg-paper-muted" : "bg-white"
                }`}
              >
                <button
                  type="button"
                  disabled={blocked}
                  data-tutorial={tutorial ? "tutorial-quotation-row" : undefined}
                  aria-disabled={blocked ? "true" : undefined}
                  aria-label={`Quotation ${row.quoteNumber}, ${row.customerName}`}
                  aria-describedby={
                    blocked || expiredWarning !== null ? reasonId : undefined
                  }
                  onClick={() =>
                    dispatch({
                      type: "quotationSelected",
                      quotation: row,
                      mode,
                      receivedDate: draftReceivedDate,
                    })
                  }
                  className={`grid w-full gap-1 px-4 py-3 text-left transition ${
                    blocked
                      ? "text-ink-400"
                      : "text-ink-900 hover:bg-paper-muted"
                  }`}
                >
                  <span className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="tnum text-small font-semibold">{row.quoteNumber}</span>
                    <span className="text-caption text-ink-500">
                      Revision {row.latestRevision} ·{" "}
                      {row.issuedRevisionCount === 1
                        ? "1 issued revision"
                        : `${row.issuedRevisionCount} issued revisions`}
                    </span>
                  </span>
                  <span className="text-small">{row.customerName}</span>
                  <span className="text-small text-ink-500">{row.subject}</span>
                  <span className="flex flex-wrap gap-2 text-caption">
                    <span className={`font-medium ${badgeClass}`}>
                      {badge}
                    </span>
                    <span className="text-ink-500">
                      {row.remainingLeafCount} of {row.leafCount} left
                    </span>
                    {row.draftPoCount > 0 ? (
                      <span className="text-ink-500">
                        {row.draftPoCount} in draft
                      </span>
                    ) : null}
                    {row.savedPoCount > 0 ? (
                      <span className="text-ink-500">
                        {row.savedPoCount} saved
                      </span>
                    ) : null}
                    {row.legacyHeaderDiscount ? (
                      <span className="text-danger-600">
                        Legacy header discount
                      </span>
                    ) : null}
                  </span>
                </button>
                {showFooter ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule px-4 py-2.5">
                    {blocked ? (
                      <p
                        id={reasonId}
                        className="min-w-0 text-caption font-medium text-danger-600"
                      >
                        {blockedCopy}
                      </p>
                    ) : expiredWarning !== null ? (
                      <p
                        id={reasonId}
                        className="min-w-0 text-caption font-medium text-internal-700"
                      >
                        {expiredWarning}
                      </p>
                    ) : null}
                    {draft !== null && onOpenDraft !== undefined ? (
                      <Button
                        size="sm"
                        className="ml-auto"
                        aria-label={`Open draft for Quotation ${row.quoteNumber}`}
                        onClick={() => onOpenDraft(draft)}
                      >
                        Open draft
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function StepTwo({
  state,
  dispatch,
  mode = "entry",
  draftReceivedDate,
  revisionAvailability,
  availabilityLoading = false,
}: Pick<
  POQuotationSelectorViewProps,
  | "state"
  | "dispatch"
  | "mode"
  | "draftReceivedDate"
  | "revisionAvailability"
  | "availabilityLoading"
>) {
  const blockOptions: QuotationBlockOptions = {
    mode,
    receivedDate: draftReceivedDate,
  };
  const availabilityFor = (
    revision: POSourceRevision
  ): POSourceAvailability | null | undefined => {
    if (revisionAvailability !== undefined) {
      return revisionAvailability[revision.revision];
    }
    return state.selectedRevision === revision.revision
      ? state.availability
      : undefined;
  };
  const selectedAvailability =
    state.selectedRevision === null
      ? undefined
      : revisionAvailability !== undefined
        ? revisionAvailability[state.selectedRevision]
        : state.availability;
  const selectedBlocked = revisionBlockReason(
    selectedAvailability,
    state.selected?.closed === true,
    blockOptions
  );
  const selectedWarning = revisionExpiredWarning(
    selectedAvailability,
    state.selected?.closed === true,
    blockOptions
  );
  const showRepurchaseNote =
    selectedBlocked === null && selectedAvailability?.allBought === true;
  return (
    <div className="grid gap-4">
      <SourceSummary state={state} />
      {state.revisionsError !== null ? (
        <p role="alert" className="text-small text-danger-600">
          {state.revisionsError}
        </p>
      ) : null}
      {state.revisionsLoading ? (
        <p className="py-6 text-center text-small text-ink-500">Loading revisions…</p>
      ) : (
        <>
          {state.revisions.length === 1 ? (
            <p className="text-small text-ink-500">
              Only issued revision, selected automatically.
            </p>
          ) : (
            <p className="text-small text-ink-500">
              This quotation has {state.revisions.length} issued revisions. Choose
              the one the purchase order follows.
            </p>
          )}
          <ul className="flex flex-col gap-2">
            {state.revisions.map((revision) => {
              const selected = state.selectedRevision === revision.revision;
              const revisionAvailability = availabilityFor(revision);
              const blocked = revisionBlockReason(
                revisionAvailability,
                state.selected?.closed === true,
                blockOptions
              );
              const warning = revisionExpiredWarning(
                revisionAvailability,
                state.selected?.closed === true,
                blockOptions
              );
              const reasonId = `po-revision-blocked-${revision.revision}`;
              return (
                <li key={revision.revision} className="grid gap-1">
                  <button
                    type="button"
                    aria-pressed={selected}
                    aria-label={`Revision ${revision.revision}`}
                    aria-describedby={
                      blocked !== null || warning !== null ? reasonId : undefined
                    }
                    disabled={blocked !== null}
                    onClick={() =>
                      dispatch({ type: "revisionSelected", revision: revision.revision })
                    }
                    className={`flex w-full items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition ${
                      blocked !== null
                        ? "border-rule bg-paper-muted text-ink-400"
                        : selected
                          ? "border-accent-500 bg-accent-50 text-ink-900"
                          : "border-rule bg-white text-ink-900 hover:border-accent-400 hover:bg-paper-muted"
                    }`}
                  >
                    <span className="text-small font-medium">
                      Revision {revision.revision}
                    </span>
                    <span className="tnum text-caption text-ink-500">
                      Issued {issuedDate(revision.issuedAt)}
                    </span>
                  </button>
                  {blocked !== null ? (
                    <p
                      id={reasonId}
                      className="px-1 text-caption font-medium text-danger-600"
                    >
                      {blocked}
                    </p>
                  ) : warning !== null ? (
                    <p
                      id={reasonId}
                      className="px-1 text-caption font-medium text-internal-700"
                    >
                      {warning}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {availabilityLoading ? (
            <p className="text-caption text-ink-500">
              Checking remaining quantities…
            </p>
          ) : null}
        </>
      )}
      {selectedBlocked !== null ? (
        <p role="alert" className="text-small font-medium text-danger-600">
          {selectedBlocked}
        </p>
      ) : selectedWarning !== null ? (
        <p role="status" className="text-small font-medium text-internal-700">
          {selectedWarning}
        </p>
      ) : null}
      {showRepurchaseNote ? (
        <p
          data-po-repurchase-note=""
          className="rounded-lg border border-accent-200 bg-accent-50/60 px-3.5 py-2.5 text-small text-ink-700"
        >
          Original target met — additional PO lines pre-fill with original quoted quantities and count as extra quantity.
        </p>
      ) : null}
      {state.selectedRevision === null && !state.revisionsLoading ? (
        <p className="text-caption text-ink-500">
          Choose a revision to link.
        </p>
      ) : null}
      {state.confirmError !== null ? (
        <p role="alert" className="text-small text-danger-600">
          {state.confirmError}
        </p>
      ) : null}
    </div>
  );
}

export function POQuotationSelectorView({
  state,
  dispatch,
  onClose,
  onConfirm,
  mode = "entry",
  draftReceivedDate,
  onOpenDraft,
  dialogRef,
  searchRef,
  onKeyDown,
  tutorial = false,
  revisionAvailability,
  availabilityLoading = false,
  taxPrompt = null,
}: POQuotationSelectorViewProps) {
  const confirming = state.confirming;
  const repairing = mode === "repair";
  const selectedAvailability =
    state.selectedRevision === null
      ? undefined
      : revisionAvailability !== undefined
        ? revisionAvailability[state.selectedRevision]
        : state.availability;
  const canLink = canLinkRevision(state, selectedAvailability, {
    availabilityLoading,
    quotationClosed: state.selected?.closed === true,
    mode,
    receivedDate: draftReceivedDate,
  });
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/45 p-5"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        data-tutorial={tutorial ? "tutorial-selector" : undefined}
        aria-label={
          repairing
            ? "Select a new quotation for the saved purchase order"
            : tutorial
              ? "Select the practice quotation for the Features Tutorial"
              : "Select a quotation for the purchase order"
        }
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`flex max-h-[85vh] w-full flex-col rounded-xl border border-rule bg-white shadow-card outline-none ${
          tutorial ? "max-w-xl" : "max-w-2xl"
        }`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-rule px-6 py-4">
          <div>
            <h2 className="text-title font-semibold text-ink-950">
              {state.step === 1
                ? repairing
                  ? "Select the new quotation"
                  : "Select a quotation"
                : "Select a revision"}
            </h2>
            <p className="text-small text-ink-500">Step {state.step} of 2</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-6 py-5">
          {state.step === 1 ? (
            <StepOne
              state={state}
              dispatch={dispatch}
              onOpenDraft={repairing ? undefined : onOpenDraft}
              mode={mode}
              draftReceivedDate={draftReceivedDate}
              tutorial={tutorial}
              searchRef={searchRef}
            />
          ) : (
            <>
              <StepTwo
                state={state}
                dispatch={dispatch}
                mode={mode}
                draftReceivedDate={draftReceivedDate}
                revisionAvailability={revisionAvailability}
                availabilityLoading={availabilityLoading}
              />
              {taxPrompt !== null ? (
                <div
                  role="group"
                  aria-label="Tax basis choice"
                  className="mt-4 rounded-lg border border-accent-200 bg-accent-50/60 p-4"
                >
                  <p className="text-small font-medium text-ink-950">
                    Tax basis differs from the quotation
                  </p>
                  <p className="mt-1 text-caption text-ink-600">
                    PO's basis: {taxPrompt.draftLabel} · Quotation's basis:{" "}
                    {taxPrompt.sourceLabel}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      aria-label="Keep PO's"
                      onClick={() => taxPrompt.onChoose("keep")}
                    >
                      Keep PO's
                    </Button>
                    <Button
                      size="sm"
                      aria-label="Use quotation's"
                      onClick={() => taxPrompt.onChoose("source")}
                    >
                      Use quotation's
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Cancel link"
                      onClick={taxPrompt.onCancel}
                    >
                      Cancel link
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>

        <div
          data-testid="po-selector-footer"
          className="flex shrink-0 items-center justify-between gap-3 border-t border-rule px-6 py-4"
        >
          {state.step === 1 ? (
            <>
              <Button
                size="sm"
                aria-label="Previous page"
                disabled={state.page <= 1 || state.rowsLoading}
                onClick={() => dispatch({ type: "pageChanged", page: state.page - 1 })}
              >
                Previous
              </Button>
              <span className="tnum whitespace-nowrap text-small text-ink-500">
                {state.rowsLoading ? "Loading… · " : ""}Page {state.page} of {state.totalPages}
              </span>
              <Button
                size="sm"
                aria-label="Next page"
                disabled={state.page >= state.totalPages || state.rowsLoading}
                onClick={() => dispatch({ type: "pageChanged", page: state.page + 1 })}
              >
                Next
              </Button>
            </>
          ) : (
            <>
              <Button
                aria-label="Back"
                disabled={confirming}
                onClick={() => dispatch({ type: "back" })}
              >
                Back
              </Button>
              <Button
                variant="primary"
                aria-label={
                  state.selectedRevision === null
                    ? "Link revision"
                    : `Link revision ${state.selectedRevision}`
                }
                data-tutorial={tutorial ? "tutorial-selector-confirm" : undefined}
                busy={confirming}
                disabled={!canLink}
                onClick={onConfirm}
              >
                {confirming
                  ? "Linking…"
                  : state.selectedRevision === null
                    ? "Link revision"
                    : `Link revision ${state.selectedRevision}`}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function POQuotationSelector({
  open,
  onClose,
  onConfirm,
  mode = "entry",
  draftReceivedDate,
  excludePOID,
  onOpenDraft,
  loadPage,
  loadRevisions,
  validate,
  loadAvailability,
  currency,
  tutorial = false,
  taxPrompt = null,
}: POQuotationSelectorProps) {
  const [state, dispatch] = useReducer(
    poSourceSelectorReducer,
    initialPOSourceSelectorState
  );
  const [revisionAvailability, setRevisionAvailability] = useState<
    Record<number, POSourceAvailability>
  >({});
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  
  
  const lastSearch = useRef(state.search);

  
  
  const openRef = useRef(open);
  openRef.current = open;
  
  
  
  const confirmToken = useRef(0);

  
  
  
  const pageLoader = useRef(loadPage);
  pageLoader.current = loadPage;
  const revisionLoader = useRef(loadRevisions);
  revisionLoader.current = loadRevisions;
  const validator = useRef(validate);
  validator.current = validate;
  const availabilityLoader = useRef(loadAvailability);
  availabilityLoader.current = loadAvailability;

  useEffect(() => {
    if (!open) {
      dispatch({ type: "reset" });
      setRevisionAvailability({});
      setAvailabilityLoading(false);
      setBusy(false);
      setConfirmError(null);
    }
  }, [open]);

  
  
  
  useEffect(() => {
    if (!open) return;
    const opener =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null;
    return () => {
      if (opener !== null && document.contains(opener)) opener.focus();
    };
  }, [open]);

  
  
  
  useEffect(() => {
    if (open && state.step === 1) searchRef.current?.focus();
  }, [open, state.step]);

  
  
  
  
  
  
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const active = document.activeElement;
    const abandoned =
      active === null ||
      active === document.body ||
      !dialog.contains(active) ||
      (active instanceof HTMLElement &&
        (active as HTMLButtonElement).disabled === true);
    if (abandoned) dialog.focus();
  });

  
  useEffect(() => {
    confirmToken.current += 1;
    setConfirmError(null);
    setBusy(false);
  }, [open, state.step, state.selected?.id, state.selectedRevision]);

  useEffect(
    () => () => {
      confirmToken.current += 1;
    },
    []
  );

  
  
  
  const handleClose = useCallback(() => {
    confirmToken.current += 1;
    setBusy(false);
    setConfirmError(null);
    onClose();
  }, [onClose]);

  
  
  
  const handleDialogKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        handleClose();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (dialog === null) return;
      const stops = Array.from(
        dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      );
      const current = stops.indexOf(document.activeElement as HTMLElement);
      const target = tabStopIndex(stops.length, current, event.shiftKey);
      if (target === -1) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      stops[target].focus();
    },
    [handleClose]
  );

  useEffect(() => {
    if (!open || state.step !== 1) return;
    let stale = false;
    dispatch({ type: "rowsLoading" });
    
    
    
    
    
    const delay = poSourceQueryDelay(lastSearch.current, state.search);
    lastSearch.current = state.search;
    const timer = setTimeout(() => {
      pageLoader
        .current({
          page: state.page,
          search: state.search,
          hideUsed: state.hideUsed,
          ...(excludePOID !== undefined && excludePOID > 0
            ? { excludePOID }
            : {}),
        })
        .then((page) => {
          if (!stale) dispatch({ type: "rowsLoaded", page });
        })
        .catch((error: unknown) => {
          if (!stale) dispatch({ type: "rowsFailed", error: errorMessage(error, "The request failed. Try again.") });
        });
    }, delay);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [open, state.step, state.page, state.search, state.hideUsed, excludePOID]);

  const selectedID = state.selected?.id ?? null;
  useEffect(() => {
    if (!open || state.step !== 2 || selectedID === null) return;
    let stale = false;
    dispatch({ type: "revisionsLoading" });
    revisionLoader
      .current(selectedID)
      .then((revisions) => {
        if (!stale) {
          dispatch({ type: "revisionsLoaded", quotationId: selectedID, revisions });
        }
      })
      .catch((error: unknown) => {
        if (!stale) {
          dispatch({
            type: "revisionsFailed",
            quotationId: selectedID,
            error: errorMessage(error, "The request failed. Try again."),
          });
        }
      });
    return () => {
      stale = true;
    };
  }, [open, state.step, selectedID]);

  
  
  useEffect(() => {
    if (!open || state.step !== 2 || selectedID === null) {
      setRevisionAvailability({});
      setAvailabilityLoading(false);
      return;
    }
    const revisions = state.revisions;
    if (revisions.length === 0) {
      setRevisionAvailability({});
      setAvailabilityLoading(false);
      return;
    }
    let stale = false;
    setRevisionAvailability({});
    setAvailabilityLoading(true);
    void Promise.allSettled(
      revisions.map((revision) =>
        availabilityLoader
          .current(selectedID, revision.revision)
          .then((availability) => [revision.revision, availability] as const)
      )
    ).then((results) => {
      if (stale) return;
      const map: Record<number, POSourceAvailability> = {};
      for (const result of results) {
        if (result.status === "fulfilled") {
          map[result.value[0]] = result.value[1];
        }
      }
      setRevisionAvailability(map);
      setAvailabilityLoading(false);
    });
    return () => {
      stale = true;
    };
  }, [open, state.step, selectedID, state.revisions]);

  const confirm = useCallback(async () => {
    if (
      state.step !== 2 ||
      state.selected === null ||
      state.selectedRevision === null ||
      state.revisionsLoading ||
      busy
    ) {
      return;
    }
    const selection = selectionOf(state);
    if (selection === null) return;
    const availability = revisionAvailability[state.selectedRevision];
    const blocked = revisionBlockReason(availability, state.selected.closed, {
      mode,
      receivedDate: draftReceivedDate,
    });
    if (availabilityLoading) return;
    if (blocked !== null) {
      setConfirmError(blocked);
      return;
    }
    const token = ++confirmToken.current;
    setBusy(true);
    setConfirmError(null);
    try {
      const outcome = await validator.current(selection);
      
      
      if (token !== confirmToken.current || !openRef.current) return;
      if (!outcome.valid) {
        setConfirmError(validationMessage(outcome.reason));
        return;
      }
      await onConfirm(selection);
    } catch (error) {
      if (token !== confirmToken.current || !openRef.current) return;
      setConfirmError(
        draftLinkRefusalMessage(
          errorMessage(error, "The request failed. Try again.")
        )
      );
    } finally {
      if (token === confirmToken.current) setBusy(false);
    }
  }, [
    state,
    onConfirm,
    revisionAvailability,
    availabilityLoading,
    busy,
    mode,
    draftReceivedDate,
  ]);

  if (!open) return null;
  return (
    <POQuotationSelectorView
      state={{
        ...state,
        confirming: busy || state.confirming,
        confirmError: confirmError ?? state.confirmError,
      }}
      dispatch={dispatch}
      onClose={handleClose}
      onConfirm={() => void confirm()}
      mode={mode}
      draftReceivedDate={draftReceivedDate}
      onOpenDraft={onOpenDraft}
      dialogRef={dialogRef}
      searchRef={searchRef}
      onKeyDown={handleDialogKeyDown}
      tutorial={tutorial}
      revisionAvailability={revisionAvailability}
      availabilityLoading={availabilityLoading}
      taxPrompt={taxPrompt}
    />
  );
}
