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
  busy?: boolean;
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
  dangerSolid:
    "bg-danger-600 text-white hover:bg-danger-700 disabled:bg-ink-200 disabled:text-ink-500",
};

const sizes: Record<ButtonSize, string> = {
  xs: "min-h-8 px-3 py-1.5 text-small",
  sm: "min-h-9 px-3.5 py-2.5 text-small",
  md: "min-h-10 px-4 py-3 text-small",
};

export const fieldClass =
  "w-full rounded-md border border-rule bg-white px-3 py-2 text-body text-ink-900 outline-hidden transition placeholder:text-ink-300 hover:border-ink-300 focus:border-accent-400 focus:ring-2 focus:ring-accent-500/20";

export function withInvalidFieldClass(classes: string): string {
  return classes
    .replace("hover:border-ink-300", "hover:border-danger-400")
    .replace("border-rule", "border-danger-400")
    .replace("focus:border-accent-400", "focus:border-danger-400")
    .replace("focus:ring-accent-500/20", "focus:ring-danger-400/30");
}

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
  label: string;
  busyLabel: string;
  busy: boolean;
  state: SaveState;
  onSave: () => void;
  invalid?: string | null;
  error?: string | null;
  hint?: string | null;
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

type BannerTone = "info" | "danger" | "warning";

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
    warning: "border-internal-200 bg-internal-50 text-internal-700",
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
  tone?: "neutral" | "internal" | "warning" | "success" | "accent" | "danger";
  children: ReactNode;
}) {
  const tones = {
    neutral: "border-rule bg-paper-subtle text-ink-500",
    internal: "border-internal-200 bg-internal-50 text-internal-700",
    warning: "border-internal-200 bg-internal-50 text-internal-700",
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
