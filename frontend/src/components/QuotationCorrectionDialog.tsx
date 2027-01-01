import { useEffect, useRef, useState } from "react";
import { Dialog } from "./Dialog";
import { Button } from "./ui";

export const QUOTATION_CORRECTION_REASON_MAX = 500;

export function correctionReasonError(reason: string): string | null {
  const trimmed = reason.trim();
  const length = Array.from(trimmed).length;
  if (length > QUOTATION_CORRECTION_REASON_MAX) {
    return `Use at most ${QUOTATION_CORRECTION_REASON_MAX} characters; this is ${length}.`;
  }
  return null;
}

export interface QuotationCorrectionDialogProps {
  open: boolean;
  quotationNumber: string;
  revision: number;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

function padRevision(revision: number): string {
  return String(revision).padStart(2, "0");
}

export function QuotationCorrectionDialog({
  open,
  quotationNumber,
  revision,
  pending,
  error,
  onCancel,
  onConfirm,
}: QuotationCorrectionDialogProps) {
  const [reason, setReason] = useState("");
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setReason("");
  }, [open]);

  if (!open) return null;
  const label = padRevision(revision);
  const validation = correctionReasonError(reason);
  const length = Array.from(reason.trim()).length;

  return (
    <Dialog
      role="dialog"
      size="lg"
      title={`Correct Revision ${label} in place?`}
      ariaLabel={`Correct quotation ${quotationNumber} revision ${label}`}
      description={`Revision ${label} stays revision ${label}; no new revision number is created. The corrected PDF replaces this revision, and the old QR code and printed copies will verify as Superseded.`}
      dismissible={!pending}
      dismissOnBackdrop
      initialFocusRef={fieldRef}
      onCancel={onCancel}
      actions={
        <>
          <Button
            aria-label="Cancel correcting the quotation"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            aria-label={`Correct Rev ${label}`}
            busy={pending}
            disabled={validation !== null}
            onClick={() => {
              if (validation !== null || pending) return;
              onConfirm(reason.trim());
            }}
          >
            {pending ? "Correcting…" : `Correct Rev ${label}`}
          </Button>
        </>
      }
    >
      <div className="grid gap-2">
        <label className="grid gap-1.5">
          <span className="text-small font-medium text-ink-700">
            Correction reason (optional)
          </span>
          <textarea
            ref={fieldRef}
            aria-label="Correction reason"
            className="min-h-24 w-full resize-y rounded-md border border-rule bg-white px-3 py-2 text-body text-ink-900 outline-hidden transition placeholder:text-ink-300 hover:border-ink-300 focus:border-accent-400 focus:ring-2 focus:ring-accent-500/20"
            value={reason}
            disabled={pending}
            placeholder="For example: fix a transposed unit price"
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <p className="tnum text-right text-caption text-ink-500">
          {length} / {QUOTATION_CORRECTION_REASON_MAX} characters
        </p>
        {validation !== null ? (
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
