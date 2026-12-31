import { useEffect, useRef, useState } from "react";
import {
  AttachPurchaseOrderDocument,
  GetActivePurchaseOrderDocumentContent,
  GetPurchaseOrderDocumentState,
  RemovePurchaseOrderDocument,
} from "@backend/backend/Quotation";
import { backend } from "@backend/models";
import {
  base64ToBytes,
  bytesToBase64,
  documentErrorMessage,
  documentVersionLabel,
  formatDocumentSize,
  MAX_PURCHASE_ORDER_DOCUMENT_BYTES,
  NO_DOCUMENT_TEXT,
  type PurchaseOrderDocumentContentDTO,
  type PurchaseOrderDocumentDTO,
  type PurchaseOrderDocumentStateDTO,
} from "../purchaseOrderDocument";
import { Dialog } from "./Dialog";
import { Button, Card, SectionHeading, StatusBanner } from "./ui";

export type DocumentPanelBusy = "idle" | "uploading" | "removing";

export interface PurchaseOrderDocumentPanelViewProps {
  state: PurchaseOrderDocumentStateDTO;
  busy?: DocumentPanelBusy;
  loading?: boolean;
  error?: string | null;
  pendingRemoval?: boolean;
  absenceConfirmed?: boolean;
  savedRecord?: boolean;
  preview?: { url: string; filename: string } | null;
  disabled?: boolean;
  compact?: boolean;
  onChooseFile: () => void;
  onView: () => void;
  onRemove: () => void;
  onConfirmRemove: () => void;
  onCancelRemove: () => void;
  onClosePreview?: () => void;
}

export function PurchaseOrderDocumentPanelView({
  state,
  busy = "idle",
  loading = false,
  error = null,
  pendingRemoval = false,
  absenceConfirmed = false,
  savedRecord = false,
  preview = null,
  disabled: disabledProp = false,
  compact: compactProp = false,
  onChooseFile,
  onView,
  onRemove,
  onConfirmRemove,
  onCancelRemove,
  onClosePreview,
}: PurchaseOrderDocumentPanelViewProps) {
  const compact = compactProp || savedRecord;
  const active: PurchaseOrderDocumentDTO | null = state.Document ?? null;
  const disabled = busy !== "idle" || loading || disabledProp;
  const versionLabel = documentVersionLabel(state);
  const uploadedDate = active?.UploadedAt ? active.UploadedAt.slice(0, 10) : "";
  const uploaderLabel =
    active !== null && active.UploadedBy > 0 ? `user #${active.UploadedBy}` : "";
  const earlierVersions =
    active === null
      ? []
      : state.Versions.filter((version) => version.ID !== active.ID);
  const retainedVersionsLabel =
    state.Versions.length === 1
      ? "1 earlier document version is kept."
      : `${state.Versions.length} earlier document versions are kept.`;

  return (
    <Card className="p-4" data-tutorial="po-document">
      {compact ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-500">
            Customer PO PDF
          </p>
          {active !== null ? (
            <span className="text-caption text-ink-500">{versionLabel}</span>
          ) : (
            <span className="rounded-full border border-rule bg-paper-subtle px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-ink-500">
              Optional
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionHeading
            title="Customer PO PDF"
            hint="One original document, kept unchanged"
          />
          {active !== null ? (
            <span className="text-caption text-ink-500">{versionLabel}</span>
          ) : null}
        </div>
      )}

      {loading ? (
        <p className="mt-2 text-small text-ink-500" role="status">
          Loading the customer PO PDF…
        </p>
      ) : active === null ? (
        <div className="mt-2 grid gap-1">
          <p className="text-small font-medium text-ink-900" data-testid="po-document-none">
            {NO_DOCUMENT_TEXT}
          </p>
          {compact ? (
            <p className="text-caption text-ink-500">
              {savedRecord
                ? "Attach it later; this does not create a correction."
                : "One original document, kept unchanged."}
            </p>
          ) : null}
          {state.Versions.length > 0 ? (
            <p className="text-caption text-ink-500">{retainedVersionsLabel}</p>
          ) : null}
        </div>
      ) : (
        <div className="mt-2 grid gap-1 text-small text-ink-700">
          <p className="font-medium break-all text-ink-900">
            {active.OriginalFilename}
          </p>
          <p className="tnum whitespace-nowrap text-caption text-ink-500">
            {formatDocumentSize(active.SizeBytes)}
            {uploadedDate !== "" ? ` · uploaded ${uploadedDate}` : ""}
            {uploaderLabel !== "" ? ` · ${uploaderLabel}` : ""}
          </p>
          {earlierVersions.length > 0 ? (
            <details className="mt-1 text-caption text-ink-500">
              <summary className="w-fit select-none font-medium text-ink-600">
                {`Earlier versions (${earlierVersions.length})`}
              </summary>
              <ul className="mt-1 grid gap-0.5">
                {earlierVersions.map((version) => (
                  <li key={version.UUID} className="tnum">
                    {`Version ${version.Version} · ${formatDocumentSize(version.SizeBytes)}${
                      version.UploadedAt !== ""
                        ? ` · uploaded ${version.UploadedAt.slice(0, 10)}`
                        : ""
                    }`}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      )}

      {active === null && absenceConfirmed ? (
        <p className="mt-1 text-caption text-ink-500">
          The final save recorded that the customer PO PDF was not available;
          attaching it later is allowed.
        </p>
      ) : null}

      {pendingRemoval && active !== null ? (
        <Dialog
          size="sm"
          title="Remove the customer PO PDF?"
          ariaLabel="Remove the customer PO PDF?"
          description="The current file stops being attached. Earlier document versions are kept, and no purchase order field changes."
          dismissible={!disabled}
          onCancel={onCancelRemove}
          actions={
            <>
              <Button
                aria-label="Keep PDF"
                data-autofocus
                onClick={onCancelRemove}
                disabled={disabled}
              >
                Keep PDF
              </Button>
              <Button
                variant="dangerSolid"
                aria-label="Remove PDF"
                onClick={onConfirmRemove}
                busy={busy === "removing"}
                disabled={disabled}
              >
                {busy === "removing" ? "Removing…" : "Remove PDF"}
              </Button>
            </>
          }
        />
      ) : compact ? (
        <div className="mt-3 grid gap-2">
          <Button
            className="w-full"
            aria-label={active === null ? "Attach customer PO PDF" : "Replace customer PO PDF"}
            onClick={onChooseFile}
            busy={busy === "uploading"}
            disabled={disabled}
          >
            {busy === "uploading"
              ? "Uploading…"
              : active === null
                ? "Attach"
                : "Replace"}
          </Button>
          {active !== null ? (
            <div className="grid grid-cols-2 gap-2">
              <Button aria-label="View customer PO PDF" onClick={onView} disabled={disabled}>
                View
              </Button>
              <Button aria-label="Remove customer PO PDF" onClick={onRemove} disabled={disabled}>
                Remove
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            aria-label={active === null ? "Attach customer PO PDF" : "Replace customer PO PDF"}
            onClick={onChooseFile}
            busy={busy === "uploading"}
            disabled={disabled}
          >
            {busy === "uploading"
              ? "Uploading…"
              : active === null
                ? "Attach"
                : "Replace"}
          </Button>
          {active !== null ? (
            <>
              <Button aria-label="View customer PO PDF" onClick={onView} disabled={disabled}>
                View
              </Button>
              <Button aria-label="Remove customer PO PDF" onClick={onRemove} disabled={disabled}>
                Remove
              </Button>
            </>
          ) : null}
        </div>
      )}

      {preview !== null ? (
        <div className="mt-3 grid gap-2 rounded-lg border border-rule p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-small font-medium text-ink-900">
              {preview.filename}
            </span>
            {onClosePreview ? (
              <Button size="sm" aria-label="Close PDF preview" onClick={onClosePreview}>
                Close preview
              </Button>
            ) : null}
          </div>
          <iframe
            title="Customer PO PDF preview"
            src={preview.url}
            className={`${compact ? "h-[20rem]" : "h-[28rem]"} w-full rounded border border-rule bg-paper-subtle`}
          />
        </div>
      ) : null}

      {error !== null ? <StatusBanner tone="danger">{error}</StatusBanner> : null}
    </Card>
  );
}

export interface PurchaseOrderDocumentPanelProps {
  purchaseOrderId: number;
  resolvePurchaseOrderId?: () => Promise<number>;
  initialState?: PurchaseOrderDocumentStateDTO | null;
  absenceConfirmed?: boolean;
  savedRecord?: boolean;
  onStateChange?: (state: PurchaseOrderDocumentStateDTO) => void;
  disabled?: boolean;
  tutorial?: boolean;
  compact?: boolean;
}

export function PurchaseOrderDocumentPanel({
  purchaseOrderId,
  resolvePurchaseOrderId,
  initialState = null,
  absenceConfirmed = false,
  savedRecord = false,
  onStateChange,
  disabled = false,
  tutorial = false,
  compact = false,
}: PurchaseOrderDocumentPanelProps) {
  const [state, setState] = useState<PurchaseOrderDocumentStateDTO>(
    initialState ?? { Document: null, Versions: [] }
  );
  const [loading, setLoading] = useState(initialState == null);
  const [busy, setBusy] = useState<DocumentPanelBusy>("idle");
  const [error, setError] = useState<string | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState(false);
  const [preview, setPreview] = useState<{ url: string; filename: string } | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const previewUrl = useRef<string | null>(null);
  const stateGeneration = useRef(0);

  const applyState = (next: PurchaseOrderDocumentStateDTO) => {
    setState(next);
    onStateChange?.(next);
  };

  const refresh = async (id: number = purchaseOrderId) => {
    const generation = stateGeneration.current + 1;
    stateGeneration.current = generation;
    try {
      const next = await GetPurchaseOrderDocumentState(id);
      if (generation !== stateGeneration.current) return;
      applyState(next);
    } finally {
      if (generation === stateGeneration.current) setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (initialState != null) {
      setLoading(false);
      return;
    }
    if (tutorial) {
      setLoading(false);
      return;
    }
    if (purchaseOrderId < 1) {
      setLoading(false);
      return;
    }
    const generation = stateGeneration.current + 1;
    stateGeneration.current = generation;
    void (async () => {
      try {
        const next = await GetPurchaseOrderDocumentState(purchaseOrderId);
        if (!cancelled && generation === stateGeneration.current) {
          applyState(next);
        }
      } catch (loadError) {
        if (!cancelled && generation === stateGeneration.current) {
          setError(documentErrorMessage(loadError));
        }
      } finally {
        if (!cancelled && generation === stateGeneration.current) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [purchaseOrderId, initialState, tutorial]);

  useEffect(() => {
    const current = previewUrl.current;
    return () => {
      if (current !== null && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(current);
      }
    };
  }, [preview]);

  const controlsDisabled =
    tutorial || disabled || busy !== "idle" || loading;

  const chooseFile = () => {
    if (tutorial) return;
    fileInput.current?.click();
  };

  const attach = async (file: File) => {
    if (tutorial || disabled) return;
    if (file.size > MAX_PURCHASE_ORDER_DOCUMENT_BYTES) {
      setError(documentErrorMessage(new Error("the customer PO PDF is larger than 20 MB")));
      return;
    }
    setBusy("uploading");
    setError(null);
    let id = purchaseOrderId;
    if (id < 1) {
      if (resolvePurchaseOrderId === undefined) {
        setError("Save the draft before attaching a customer PO PDF.");
        setBusy("idle");
        return;
      }
      try {
        id = await resolvePurchaseOrderId();
      } catch (createError) {
        setError(documentErrorMessage(createError));
        setBusy("idle");
        return;
      }
    }
    try {
      const buffer = await file.arrayBuffer();
      await AttachPurchaseOrderDocument(
        new backend.PurchaseOrderDocumentUploadInput({
          PurchaseOrderID: id,
          DataBase64: bytesToBase64(new Uint8Array(buffer)),
          Filename: file.name,
        })
      );
      await refresh(id);
      setPendingRemoval(false);
    } catch (uploadError) {
      setError(documentErrorMessage(uploadError));
    } finally {
      setBusy("idle");
    }
  };

  const view = async () => {
    setBusy("uploading");
    setError(null);
    try {
      const content: PurchaseOrderDocumentContentDTO =
        await GetActivePurchaseOrderDocumentContent(purchaseOrderId);
      if (typeof URL.createObjectURL !== "function") {
        setError("This build cannot open a PDF preview. The document is still attached.");
        return;
      }
      const blob = new Blob([base64ToBytes(content.DataBase64)], {
        type: content.ContentType || "application/pdf",
      });
      const url = URL.createObjectURL(blob);
      if (previewUrl.current !== null) {
        URL.revokeObjectURL(previewUrl.current);
      }
      previewUrl.current = url;
      setPreview({
        url,
        filename: content.Filename || state.Document?.OriginalFilename || "customer-po.pdf",
      });
    } catch (viewError) {
      setError(documentErrorMessage(viewError));
    } finally {
      setBusy("idle");
    }
  };

  const closePreview = () => {
    if (previewUrl.current !== null && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = null;
    }
    setPreview(null);
  };

  const remove = async () => {
    setBusy("removing");
    setError(null);
    try {
      await RemovePurchaseOrderDocument(purchaseOrderId, true);
      await refresh();
      setPendingRemoval(false);
    } catch (removeError) {
      setError(documentErrorMessage(removeError));
    } finally {
      setBusy("idle");
    }
  };

  return (
    <>
      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf"
        aria-label="Customer PO PDF file"
        className="sr-only"
        disabled={controlsDisabled}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void attach(file);
        }}
      />
      <PurchaseOrderDocumentPanelView
        state={state}
        compact={compact}
        busy={busy}
        loading={loading}
        error={error}
        pendingRemoval={pendingRemoval}
        absenceConfirmed={absenceConfirmed}
        savedRecord={savedRecord}
        preview={preview}
        disabled={disabled}
        onChooseFile={chooseFile}
        onView={() => void view()}
        onRemove={() => setPendingRemoval(true)}
        onConfirmRemove={() => void remove()}
        onCancelRemove={() => setPendingRemoval(false)}
        onClosePreview={closePreview}
      />
    </>
  );
}
