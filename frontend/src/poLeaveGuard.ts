import { useCallback, useRef, useState } from "react";

export type AppPage =
  | "home"
  | "create"
  | "drafts"
  | "archive"
  | "detail"
  | "po"
  | "po-drafts"
  | "po-archive"
  | "reports"
  | "admin-clients"
  | "admin-team"
  | "admin-company"
  | "admin-backups"
  | "approvals"
  | "settings"
  | "quotation-settings"
  | "po-settings";

export interface LeaveGuardOptions {
  dirtyPages?: Partial<Record<AppPage, boolean>>;
  describe?: (page: AppPage) => string;
  onDiscard?: (page: AppPage) => void;
}

export interface AppLeaveGuard {
  dirty: boolean;
  setDirty: (dirty: boolean) => void;
  pendingPage: AppPage | null;
  pendingDescription: string;
  pendingReturnFocus: HTMLElement | null;
  request: (next: AppPage, after?: () => void) => void;
  keepEditing: () => void;
  discard: () => void;
}

const PO_DISCARD_DESCRIPTION =
  "The draft was saved earlier. Changes since then will be lost.";

export function leaveGuardDescription(page: AppPage): string {
  switch (page) {
    case "create":
      return "The quotation in the editor has unsaved changes. They will be lost.";
    case "admin-company":
      return "The company profile has unsaved changes. They will be lost.";
    default:
      return PO_DISCARD_DESCRIPTION;
  }
}

export function usePurchaseOrderLeaveGuard(
  currentPage: AppPage,
  navigate: (page: AppPage) => void,
  options?: LeaveGuardOptions
): AppLeaveGuard {
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<{
    page: AppPage;
    after: (() => void) | null;
    returnFocus: HTMLElement | null;
  } | null>(null);

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const pageIsDirty = useCallback(
    (candidate: AppPage): boolean =>
      optionsRef.current?.dirtyPages?.[candidate] === true ||
      (candidate === "po" && dirty),
    [dirty]
  );

  const request = useCallback(
    (next: AppPage, after?: () => void) => {
      if (pageIsDirty(currentPage) && (next !== currentPage || after !== undefined)) {
        const active = typeof document === "undefined" ? null : document.activeElement;
        const trigger =
          active instanceof HTMLElement &&
          active.closest('[role="alertdialog"]') === null
            ? active
            : null;
        setPending((previous) => ({
          page: next,
          after: after ?? null,
          returnFocus: trigger ?? previous?.returnFocus ?? null,
        }));
        return;
      }
      if (after) {
        after();
        return;
      }
      navigate(next);
    },
    [currentPage, navigate, pageIsDirty]
  );

  const keepEditing = useCallback(() => setPending(null), []);

  const discard = useCallback(() => {
    if (pending === null) return;
    const target = pending;
    const source = currentPage;
    setPending(null);
    setDirty(false);
    optionsRef.current?.onDiscard?.(source);
    if (target.after) {
      target.after();
      return;
    }
    navigate(target.page);
  }, [currentPage, navigate, pending]);

  const describe = optionsRef.current?.describe ?? leaveGuardDescription;

  return {
    dirty,
    setDirty,
    pendingPage: pending?.page ?? null,
    pendingDescription: pending === null ? "" : describe(currentPage),
    pendingReturnFocus: pending?.returnFocus ?? null,
    request,
    keepEditing,
    discard,
  };
}
