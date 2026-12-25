import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  JSX,
  ReactNode,
  Ref,
} from "react";

type ButtonVariant =
  | "primary"
  | "dark"
  | "secondary"
  | "ghost"
  | "danger"
  | "dangerSolid";
type ButtonSize = "xs" | "sm" | "md";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leading?: ReactNode;
  /**
   * #743: this button's own request is in flight. Sets `aria-busy="true"` and
   * `disabled` (so it cannot be pressed twice); the cursor map shows `progress`
   * on it. Other controls blocked meanwhile use plain `disabled` and keep
   * `not-allowed`.
   */
  busy?: boolean;
  /**
   * #518: a caller may hold the element (the saved record returns focus to the
   * repair action after a cancelled repair). Forwarded to the real button.
   */
  ref?: Ref<HTMLButtonElement>;
}

const base =
  "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-[transform,background-color,border-color,color,opacity] duration-150 ease-out-quart active:scale-[0.98] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/50 disabled:opacity-45 disabled:active:scale-100";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-accent-700 text-white hover:bg-accent-600 disabled:bg-ink-200 disabled:text-ink-500",
  dark:
    "bg-ink-900 text-white hover:bg-ink-800 disabled:bg-ink-200 disabled:text-ink-500",
  secondary:
    "border border-rule-strong bg-white text-ink-700 hover:border-ink-300 hover:text-ink-900",
  ghost:
    "text-ink-500 hover:bg-paper-muted hover:text-ink-900",
  danger:
    "border border-danger-200 bg-white text-danger-600 hover:bg-danger-50",
  // The destructive primary of a confirmation dialog (#731): filled, so the
  // irreversible choice is the one visually loud thing in the footer.
  dangerSolid:
    "bg-danger-600 text-white hover:bg-danger-700 disabled:bg-ink-200 disabled:text-ink-500",
};

const sizes: Record<ButtonSize, string> = {
  xs: "min-h-8 px-3 py-1.5 text-small",
  sm: "min-h-9 px-3.5 py-2.5 text-small",
  md: "min-h-10 px-4 py-3 text-small",
};

/** The class for a standard text input in the settings forms. Shared so the
 *  panels and the page cannot drift apart. */
export const fieldClass =
  "w-full rounded-md border border-rule bg-white px-3 py-2 text-body text-ink-900 outline-hidden transition placeholder:text-ink-300 hover:border-ink-300 focus:border-accent-400 focus:ring-2 focus:ring-accent-500/20";

/** Swaps the neutral border/focus tokens on a shared field class for the
 *  danger ones (rc3 C8). The default string is untouched, so valid markup
 *  keeps its exact classes. */
export function withInvalidFieldClass(classes: string): string {
  return classes
    .replace("hover:border-ink-300", "hover:border-danger-400")
    .replace("border-rule", "border-danger-400")
    .replace("focus:border-accent-400", "focus:border-danger-400")
    .replace("focus:ring-accent-500/20", "focus:ring-danger-400/30");
}

/** Deterministic id for a field's error message. A caller can supply its own
 *  errorId when a label is not unique enough. */
export function fieldErrorId(
  prefix: string,
  label: string,
  errorId?: string
): string {
  if (errorId !== undefined && errorId !== "") return errorId;
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${prefix}-${slug || "field"}`;
}

/** The small warning line under an invalid shared control. */
export function FieldError({
  id,
  message,
}: {
  id: string;
  message: string;
}): JSX.Element {
  return (
    <span
      id={id}
      className="flex items-start gap-1 text-caption text-danger-600"
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden="true"
        className="mt-0.5 shrink-0"
      >
        <path d="M8 2.2 14.2 13.2H1.8L8 2.2Z" strokeLinejoin="round" />
        <path d="M8 6.2v3.4M8 11.5v.1" strokeLinecap="round" />
      </svg>
      <span>{message}</span>
    </span>
  );
}

export interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "date" | "email" | "number";
  placeholder?: string;
  onBlur?: () => void;
  onFocus?: () => void;
  invalid?: boolean;
  errorMessage?: string;
  errorId?: string;
}

export function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  onBlur,
  onFocus,
  invalid = false,
  errorMessage,
  errorId,
}: FieldProps) {
  const error = invalid ? errorMessage : undefined;
  const showError = error !== undefined && error !== "";
  const describedBy = showError
    ? fieldErrorId("field-error", label, errorId)
    : undefined;
  return (
    <label
      className="grid gap-1.5"
      data-invalid-field={invalid ? label : undefined}
    >
      <span className="text-small font-medium text-ink-700">{label}</span>
      <input
        type={type}
        aria-label={label}
        className={invalid ? withInvalidFieldClass(fieldClass) : fieldClass}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onFocus={onFocus}
        aria-invalid={invalid ? "true" : undefined}
        aria-describedby={describedBy}
      />
      {showError && describedBy ? (
        <FieldError id={describedBy} message={error} />
      ) : null}
    </label>
  );
}

export interface TextAreaFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  errorMessage?: string;
  errorId?: string;
}

export function TextAreaField({
  label,
  value,
  onChange,
  invalid = false,
  errorMessage,
  errorId,
}: TextAreaFieldProps) {
  const error = invalid ? errorMessage : undefined;
  const showError = error !== undefined && error !== "";
  const describedBy = showError
    ? fieldErrorId("field-error", label, errorId)
    : undefined;
  return (
    <label
      className="grid gap-1.5"
      data-invalid-field={invalid ? label : undefined}
    >
      <span className="text-small font-medium text-ink-700">{label}</span>
      <textarea
        aria-label={label}
        className={`${
          invalid ? withInvalidFieldClass(fieldClass) : fieldClass
        } min-h-20 resize-y`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={invalid ? "true" : undefined}
        aria-describedby={describedBy}
      />
      {showError && describedBy ? (
        <FieldError id={describedBy} message={error} />
      ) : null}
    </label>
  );
}

// The default is `type="button"`, not the HTML default. A bare <button> is a
// submit button, so inside a form the common case -- a button that just does
// something -- submits by accident: the logo picker never opened with a
// required field empty (#338), and two Cancel buttons created the record on
// the way out (#342). A button that means to submit says type="submit".
export function Button({
  variant = "secondary",
  size = "md",
  leading,
  className = "",
  children,
  type = "button",
  busy = false,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      {...rest}
      disabled={busy || disabled}
      aria-busy={busy || undefined}
    >
      {leading}
      {children}
    </button>
  );
}

export function Card({
  className = "",
  children,
  ...rest
}: {
  className?: string;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLDivElement>, "className" | "children">) {
  return (
    <div
      {...rest}
      className={`rounded-xl border border-rule bg-white shadow-card ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionHeading({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <h2 className="text-caption font-medium uppercase tracking-[0.14em] text-ink-500">
        {title}
      </h2>
      <div className="h-px flex-1 bg-rule" />
      {hint ? <span className="tnum text-caption text-ink-500">{hint}</span> : null}
      {action}
    </div>
  );
}

export type SaveState = "saved" | "dirty" | "saving";

/** The live save readout, shared by the four Company settings save rows and
 *  the wording panel's heading. Wrapped in role="status" so the state change is
 *  announced rather than only repainted. */
export function SaveStateChip({ state }: { state: SaveState }): JSX.Element {
  if (state === "saving") {
    return (
      <span role="status" className="flex items-center">
        <Badge tone="internal">Saving…</Badge>
      </span>
    );
  }
  if (state === "dirty") {
    return (
      <span role="status" className="flex items-center">
        <Badge tone="accent">Unsaved changes</Badge>
      </span>
    );
  }
  return (
    <span role="status" className="flex items-center gap-1.5 text-caption text-ink-400">
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M3 8.5l3.2 3.2L13 5" />
      </svg>
      Saved
    </span>
  );
}

/**
 * The one save row every Company settings tab renders (#432): a primary
 * button with a busy label, the standing reason the save is refused when the
 * store would bounce it (otherwise the live Save chip), and a failed save's
 * reason in a banner under the row.
 *
 * It exists so the four tabs cannot drift into four shapes — the old footer
 * button saved everything from everywhere; now each tab saves itself, and this
 * is what "saving itself" looks like. The Units tab's row is the precedent it
 * was extracted from.
 */
export function SaveRow({
  label,
  busyLabel,
  busy,
  state,
  onSave,
  invalid = null,
  error = null,
  hint = null,
  disabled = false,
}: {
  /** The idle button label, e.g. "Save wording and colours". */
  label: string;
  /** The busy button label, e.g. "Saving…". */
  busyLabel: string;
  /** True while the tab's save is in flight. */
  busy: boolean;
  /** The live save state, shown as the chip beside the button. */
  state: SaveState;
  /** Runs the tab's save. */
  onSave: () => void;
  /** Why the save is unavailable: the store would refuse it. Shown inline
   *  beside the button, in place of the chip, and the button is disabled. */
  invalid?: string | null;
  /** A failed save's reason, shown in a banner under the row. */
  error?: string | null;
  /** A standing note under the row when there is nothing to report. */
  hint?: string | null;
  /** Extra reason to disable the button (a load still in flight). */
  disabled?: boolean;
}): JSX.Element {
  const refused = invalid !== null && invalid !== "";
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={onSave} busy={busy} disabled={disabled || refused}>
          {busy ? busyLabel : label}
        </Button>
        {refused ? (
          <span className="text-caption text-ink-500">{invalid}</span>
        ) : (
          <SaveStateChip state={state} />
        )}
      </div>
      {error !== null && error !== "" ? (
        <div className="mt-3">
          <StatusBanner tone="danger">{error}</StatusBanner>
        </div>
      ) : hint !== null && hint !== "" ? (
        <p className="mt-2 text-caption leading-relaxed text-ink-400">{hint}</p>
      ) : null}
    </>
  );
}

type BannerTone = "info" | "danger";

export function StatusBanner({
  tone,
  children,
}: {
  tone: BannerTone;
  children: ReactNode;
}) {
  const tones: Record<BannerTone, string> = {
    info: "border-rule bg-paper-subtle text-ink-700",
    danger: "border-danger-200 bg-danger-50 text-danger-700",
  };
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={`animate-status-in rounded-lg border px-4 py-2.5 text-small ${tones[tone]}`}
    >
      {children}
    </div>
  );
}

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "internal" | "success" | "accent" | "danger";
  children: ReactNode;
}) {
  const tones = {
    neutral: "border-rule bg-paper-subtle text-ink-500",
    internal: "border-internal-200 bg-internal-50 text-internal-700",
    success: "border-success-200 bg-success-50 text-success-700",
    accent: "border-accent-200 bg-accent-50 text-accent-700",
    danger: "border-danger-200 bg-danger-50 text-danger-700",
  } as const;
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-micro font-medium uppercase ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
