import type { JSX } from "react";
import { Button, StatusBanner } from "./ui";

export function RecoveryBanner({
  label,
  busy,
  error,
  onRestore,
  onDiscard,
}: {
  label: string;
  busy: boolean;
  error: string | null;
  onRestore: () => void;
  onDiscard: () => void;
}): JSX.Element {
  return (
    <div
      className="mx-auto w-full max-w-[1560px] px-5 pt-5 lg:px-8"
      role="status"
    >
      <StatusBanner tone="info">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span>
            Vera found unsaved work from {label}. Restore it or discard it.
            {error ? ` ${error}` : ""}
          </span>
          <span className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={onRestore}
              busy={busy}
            >
              {busy ? "Restoring…" : "Restore"}
            </Button>
            <Button variant="ghost" size="sm" onClick={onDiscard} disabled={busy}>
              Discard
            </Button>
          </span>
        </span>
      </StatusBanner>
    </div>
  );
}
