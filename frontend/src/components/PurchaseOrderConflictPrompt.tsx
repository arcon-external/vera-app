import {
  conflictWarning,
  formatHistoryTime,
  type PurchaseOrderConflictDTO,
} from "../poCorrection";
import { Dialog } from "./Dialog";
import { Button } from "./ui";

// Issue #473: the one warning a stale save receives. It is modal, because the
// decision is exactly two choices -- Cancel, which keeps every unsaved value in
// the editor, or Overwrite, which rechecks the version and applies the working
// copy while keeping the replaced version in the history.
//
// Wave 2: when the record is saved, Overwrite would be guaranteed to fail
// (po_not_draft). The same dialog then offers the correction flow instead, which
// carries the working copy into the form and requires the reason a saved-record
// write needs. The text always comes from the server's current version, actor
// and time, so a second intervening save refreshes these words instead of
// silently applying the older warning.

export interface PurchaseOrderConflictPromptProps {
  conflict: PurchaseOrderConflictDTO;
  overwriting: boolean;
  /**
   * True when the editor is a draft and the record is already saved: the only
   * safe offer is the correction transition, never a promised overwrite.
   */
  savedTransition?: boolean;
  onCancel: () => void;
  /** Opens the correction form with the working copy and a required reason. */
  onCorrectSaved: () => void;
  onOverwrite: () => void;
}

export function PurchaseOrderConflictPrompt({
  conflict,
  overwriting,
  savedTransition = false,
  onCancel,
  onCorrectSaved,
  onOverwrite,
}: PurchaseOrderConflictPromptProps) {
  const facts = [
    { label: "Current version", value: String(conflict.CurrentVersion) },
    ...(formatHistoryTime(conflict.UpdatedAt) === ""
      ? []
      : [{ label: "Saved at", value: formatHistoryTime(conflict.UpdatedAt) }]),
  ];

  return (
    <Dialog
      size="lg"
      title="This purchase order changed"
      ariaLabel="This purchase order changed"
      description={conflictWarning(conflict, savedTransition)}
      onCancel={onCancel}
      actions={
        <>
          <Button
            aria-label="Cancel and keep editing"
            data-autofocus
            onClick={onCancel}
          >
            Cancel
          </Button>
          {savedTransition ? (
            <Button
              variant="primary"
              aria-label="Correct saved record"
              disabled={overwriting}
              onClick={onCorrectSaved}
            >
              {overwriting ? "Opening the correction…" : "Correct saved record"}
            </Button>
          ) : (
            <Button
              variant="dangerSolid"
              aria-label="Overwrite"
              disabled={overwriting}
              onClick={onOverwrite}
            >
              {overwriting ? "Overwriting…" : "Overwrite"}
            </Button>
          )}
        </>
      }
    >
      <dl className="grid gap-1.5 rounded-lg border border-rule bg-paper px-4 py-3 text-small">
        {facts.map((fact) => (
          <div key={fact.label} className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-500">{fact.label}</dt>
            <dd className="tnum font-medium text-ink-900">{fact.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-caption text-ink-500">
        {savedTransition
          ? "Cancel keeps everything you have typed. Correct saved record carries your working copy into the correction form, where a reason is required and the replaced values are kept in the history."
          : "Cancel keeps everything you have typed. Overwrite applies your working copy to the current record and keeps the replaced values in the correction history."}
      </p>
    </Dialog>
  );
}
