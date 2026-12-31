import {
  conflictWarning,
  formatHistoryTime,
  type PurchaseOrderConflictDTO,
} from "../poCorrection";
import { Dialog } from "./Dialog";
import { Button } from "./ui";

export interface PurchaseOrderConflictPromptProps {
  conflict: PurchaseOrderConflictDTO;
  overwriting: boolean;
  savedTransition?: boolean;
  onCancel: () => void;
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
              busy={overwriting}
              onClick={onCorrectSaved}
            >
              {overwriting ? "Opening the correction…" : "Correct saved record"}
            </Button>
          ) : (
            <Button
              variant="dangerSolid"
              aria-label="Overwrite"
              busy={overwriting}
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
