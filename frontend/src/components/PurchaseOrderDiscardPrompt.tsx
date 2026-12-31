import { Dialog } from "./Dialog";
import { Button } from "./ui";

export function PurchaseOrderDiscardPrompt({
  onKeepEditing,
  onDiscard,
  returnFocus,
  description = "The draft was saved earlier. Changes since then will be lost.",
}: {
  onKeepEditing: () => void;
  onDiscard: () => void;
  returnFocus?: HTMLElement | null;
  description?: string;
}) {
  return (
    <Dialog
      size="md"
      title="Discard unsaved changes?"
      ariaLabel="Discard unsaved changes?"
      description={description}
      returnFocus={returnFocus}
      onCancel={onKeepEditing}
      actions={
        <>
          <Button
            aria-label="Keep editing"
            data-autofocus
            onClick={onKeepEditing}
          >
            Keep editing
          </Button>
          <Button
            variant="dangerSolid"
            aria-label="Discard changes"
            onClick={onDiscard}
          >
            Discard changes
          </Button>
        </>
      }
    />
  );
}
