import { useEffect, useRef, useState } from "react";
import { Dialog } from "./Dialog";
import { Button } from "./ui";

export const QUOTATION_CLOSE_REASON_MAX = 500;

export function closeReasonError(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed === "") {
    return "Give a reason for closing this quotation.";
  }
  const length = Array.from(trimmed).length;
  if (length > QUOTATION_CLOSE_REASON_MAX) {
    return `Use at most ${QUOTATION_CLOSE_REASON_MAX} characters; this is ${length}.`;
  }
  return null;
}

export interface QuotationCloseDialogProps {
  open: boolean;
  isAdmin: boolean;
  quotationNumber: string;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

export function QuotationCloseDialog({
  open,
  isAdmin,
  quotationNumber,
  pending,
  error,
  onCancel,
  onConfirm,
}: QuotationCloseDialogProps) {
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
      description="The unbought remainder stops being Unsold and becomes Closed Loss. Reopening restores it; the who, when and why stay in the record."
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
