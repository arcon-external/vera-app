import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";

// The one modal shell for Vera's confirmations (issue #731).
//
// Every confirmation used to carry its own layout: a danger-bordered card with
// small left-aligned buttons here, a header/body/footer panel there. This shell
// fixes the shape once: backdrop, a centred panel, title (+ description), a
// body slot, and a footer whose actions sit on the right with Cancel left of
// the primary. It also owns the behaviour every caller used to hand-roll: a
// focus trap, Escape as Cancel, initial focus on the safe action, and focus
// restoration to whatever opened it.
//
// It renders in place (no portal): the snapshot harness and the SSR suites see
// the markup, and a caller keeps deciding when the dialog exists by mounting it.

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
  /** `alertdialog` for confirmations, `dialog` for anything with a form. */
  role?: "alertdialog" | "dialog";
  size?: DialogSize;
  title: ReactNode;
  description?: ReactNode;
  /**
   * An explicit accessible name, for callers whose tests and assistive tech
   * already know the dialog by a name that differs from its heading. When set
   * it replaces `aria-labelledby`.
   */
  ariaLabel?: string;
  /** Escape (and a backdrop click, if enabled) call this. */
  onCancel: () => void;
  /** False while a request is in flight: Escape and the backdrop do nothing. */
  dismissible?: boolean;
  /** Treat a click on the scrim as Cancel. Off by default: confirmations are explicit. */
  dismissOnBackdrop?: boolean;
  /**
   * Initial focus. Defaults to the element marked `data-autofocus` (put it on
   * the safe action of a destructive dialog), then the first control in the
   * body, then the first control in the footer.
   */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Where focus returns on close; defaults to the element focused on mount. */
  returnFocus?: HTMLElement | null;
  /** Muted text left of the actions (a requirement reminder, a count). */
  footerNote?: ReactNode;
  /** The actions: Cancel/secondary first, the primary last. */
  actions: ReactNode;
  children?: ReactNode;
  /** Extra `data-*` hooks keep working through this passthrough. */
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
  // The mount effect owns focus; everything it calls stays fresh through refs
  // so a parent re-render can neither re-run it nor steal focus a second time.
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  const canDismiss = useRef(dismissible);
  canDismiss.current = dismissible;
  const restoreTo = useRef<HTMLElement | null>(returnFocus ?? null);
  const initialRef = useRef(initialFocusRef);
  initialRef.current = initialFocusRef;

  useEffect(() => {
    // A newer opener (a tab click replacing the Cancel action) moves the target.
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
        // The dialog owns Escape; the app's global shortcut listener must not
        // read the same key as a page action.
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
