import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";

type DialogSize = "sm" | "md" | "lg" | "xl";

const sizeClass: Record<DialogSize, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-2xl",
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
}

export interface DialogProps {
  role?: "alertdialog" | "dialog";
  size?: DialogSize;
  title: ReactNode;
  description?: ReactNode;
  ariaLabel?: string;
  onCancel: () => void;
  dismissible?: boolean;
  dismissOnBackdrop?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  returnFocus?: HTMLElement | null;
  footerNote?: ReactNode;
  actions: ReactNode;
  children?: ReactNode;
  dataAttributes?: Record<`data-${string}`, string | boolean | undefined>;
}

export function Dialog({
  role = "alertdialog",
  size = "md",
  title,
  description,
  ariaLabel,
  onCancel,
  dismissible = true,
  dismissOnBackdrop = false,
  initialFocusRef,
  returnFocus,
  footerNote,
  actions,
  children,
  dataAttributes,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  const canDismiss = useRef(dismissible);
  canDismiss.current = dismissible;
  const restoreTo = useRef<HTMLElement | null>(returnFocus ?? null);
  const initialRef = useRef(initialFocusRef);
  initialRef.current = initialFocusRef;

  useEffect(() => {
    if (returnFocus !== null && returnFocus !== undefined) {
      restoreTo.current = returnFocus;
    }
  }, [returnFocus]);

  useEffect(() => {
    const panel = panelRef.current;
    if (
      restoreTo.current === null &&
      document.activeElement instanceof HTMLElement
    ) {
      restoreTo.current = document.activeElement;
    }
    if (panel !== null) {
      const explicit = initialRef.current?.current ?? null;
      const marked = panel.querySelector<HTMLElement>("[data-autofocus]");
      const body = panel.querySelector<HTMLElement>("[data-dialog-body]");
      const inBody = body === null ? [] : focusableWithin(body);
      const target =
        explicit ?? marked ?? inBody[0] ?? focusableWithin(panel)[0] ?? panel;
      target.focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (canDismiss.current) cancel.current();
        return;
      }
      if (event.key !== "Tab" || panel === null) return;
      const focusable = focusableWithin(panel);
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const inside = panel.contains(active);
      if (event.shiftKey && (active === first || !inside)) {
        event.preventDefault();
        last.focus();
        return;
      }
      if (!event.shiftKey && (active === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      const target = restoreTo.current;
      if (target !== null && target.isConnected) target.focus();
    };
  }, []);

  const hasBody = children !== undefined && children !== null && children !== false;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink-950/45 p-4 sm:p-6"
      role="presentation"
      onClick={dismissOnBackdrop && dismissible ? onCancel : undefined}
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel === undefined ? titleId : undefined}
        aria-describedby={description === undefined ? undefined : descriptionId}
        tabIndex={-1}
        className={`flex max-h-[90vh] w-full ${sizeClass[size]} flex-col rounded-xl border border-rule bg-white shadow-card outline-hidden`}
        onClick={(event) => event.stopPropagation()}
        {...dataAttributes}
      >
        <div className="px-6 pt-6">
          <h2
            id={titleId}
            className="break-words text-title font-semibold text-ink-950"
          >
            {title}
          </h2>
          {description === undefined ? null : (
            <div
              id={descriptionId}
              className="mt-1.5 break-words text-small text-ink-500"
            >
              {description}
            </div>
          )}
        </div>

        {hasBody ? (
          <div
            data-dialog-body
            className="min-h-0 flex-1 overflow-y-auto px-6 pb-1 pt-4"
          >
            {children}
          </div>
        ) : null}

        <div className={`${hasBody ? "mt-4" : "mt-6"} flex flex-col gap-3 border-t border-rule px-6 py-4 sm:flex-row sm:items-center sm:justify-between`}>
          {footerNote === undefined ? null : (
            <p className="break-words text-caption text-ink-500">{footerNote}</p>
          )}
          <div className="ml-auto flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:justify-end [&>button]:w-full sm:[&>button]:w-auto">
            {actions}
          </div>
        </div>
      </div>
    </div>
  );
}
