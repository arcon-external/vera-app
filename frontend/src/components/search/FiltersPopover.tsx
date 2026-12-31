import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../ui";

export interface FiltersPopoverProps {
  id: string;
  activeCount: number;
  children: ReactNode;
  onClear: () => void;
  label?: string;
  align?: "start" | "end";
  defaultOpen?: boolean;
}

export interface FilterFieldProps {
  label: string;
  hint?: string;
  children: ReactNode;
}

export function FilterField({ label, hint, children }: FilterFieldProps) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1.5">
      <span className="text-small font-medium text-ink-700">{label}</span>
      {children}
      {hint !== undefined ? <span className="text-caption text-ink-400">{hint}</span> : null}
    </div>
  );
}

function FunnelIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="text-ink-400"
    >
      <path d="M4 6h16M7 12h10M10 18h4" />
    </svg>
  );
}

export function FiltersPopover({
  id,
  activeCount,
  children,
  onClear,
  label = "Filters",
  align = "start",
  defaultOpen = false,
}: FiltersPopoverProps) {
  const [open, setOpen] = useState(defaultOpen);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (wrapRef.current?.contains(target as Node) === true) return;
      if (target?.closest?.('[role="listbox"]') != null) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open || defaultOpen) return;
    const first = panelRef.current?.querySelector<HTMLElement>(
      'input:not([disabled]),button:not([disabled]),[tabindex]:not([tabindex="-1"])'
    );
    first?.focus();
  }, [open, defaultOpen]);

  const countLabel =
    activeCount === 0
      ? "No filters active"
      : `${activeCount} ${activeCount === 1 ? "filter" : "filters"} active`;

  return (
    <div ref={wrapRef} className="relative">
      <Button
        ref={triggerRef}
        aria-label={activeCount > 0 ? `${label}, ${activeCount} active` : label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
        className={`h-10 min-h-10 px-3 py-0 ${open ? "border-ink-300 text-ink-900" : ""}`}
      >
        <FunnelIcon />
        <span>{label}</span>
        {activeCount > 0 ? (
          <span
            aria-hidden="true"
            className="tnum flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent-700 px-1 text-[11px] font-semibold leading-none text-white"
          >
            {activeCount > 99 ? "99+" : activeCount}
          </span>
        ) : null}
      </Button>
      <div
        ref={panelRef}
        id={id}
        role="dialog"
        aria-label={label}
        hidden={!open}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close(true);
          }
        }}
        className={`z-30 rounded-xl border border-rule bg-white shadow-pop max-sm:fixed max-sm:inset-x-3 max-sm:bottom-3 sm:absolute sm:top-full sm:mt-2 sm:w-[28rem] ${
          align === "end" ? "sm:right-0" : "sm:left-0"
        }`}
      >
        <div className="grid max-h-[min(65vh,34rem)] gap-4 overflow-y-auto scroll-thin p-4">
          {children}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-rule px-4 py-3">
          <span className="tnum text-small text-ink-500">{countLabel}</span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" disabled={activeCount === 0} onClick={onClear}>
              Clear filters
            </Button>
            <Button size="sm" onClick={() => close(true)}>
              Done
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
