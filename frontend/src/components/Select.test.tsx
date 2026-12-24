import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Select } from "./Select";

// ---------------------------------------------------------------------------
// Verbatim copy of the pre-rc3 Select, kept here as the parity oracle for the
// unchanged default markup (rc3 C8).
// ---------------------------------------------------------------------------

interface OldSelectOption {
  value: string | number;
  label: string;
}

interface OldSelectProps {
  value: string | number;
  options: readonly OldSelectOption[];
  onChange: (value: string | number) => void;
  className?: string;
  ariaLabel?: string;
}

const OLD_MENU_MAX_HEIGHT = 256;
const OLD_MENU_GAP = 4;
const OLD_VIEWPORT_MARGIN = 12;

function OldSelect({
  value,
  options,
  onChange,
  className = "",
  ariaLabel,
}: OldSelectProps) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useRef(`select-${Math.random().toString(36).slice(2, 9)}`);

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selectedLabel = selectedIndex >= 0 ? options[selectedIndex].label : "";

  const calcPos = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const flip = spaceBelow < OLD_MENU_MAX_HEIGHT + OLD_MENU_GAP + OLD_VIEWPORT_MARGIN;
    setPos({
      top: flip
        ? Math.max(OLD_VIEWPORT_MARGIN, rect.top - OLD_MENU_MAX_HEIGHT - OLD_MENU_GAP)
        : rect.bottom + OLD_MENU_GAP,
      left: rect.left,
      width: rect.width,
    });
  }, []);

  const openMenu = useCallback(() => {
    calcPos();
    setHighlighted(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }, [calcPos, selectedIndex]);

  const close = useCallback(() => setOpen(false), []);

  const commit = useCallback(
    (index: number) => {
      const option = options[index];
      if (!option) return;
      onChange(option.value);
      close();
      triggerRef.current?.focus();
    },
    [options, onChange, close]
  );

  const onTriggerKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (!open) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openMenu();
        }
        return;
      }
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          setHighlighted((current) => Math.min(current + 1, options.length - 1));
          break;
        case "ArrowUp":
          event.preventDefault();
          setHighlighted((current) => Math.max(current - 1, 0));
          break;
        case "Home":
          event.preventDefault();
          setHighlighted(0);
          break;
        case "End":
          event.preventDefault();
          setHighlighted(options.length - 1);
          break;
        case "Enter":
        case " ":
          event.preventDefault();
          commit(highlighted);
          break;
        case "Escape":
        case "Tab":
          close();
          break;
        default:
          break;
      }
    },
    [open, openMenu, options.length, commit, highlighted, close]
  );

  useEffect(() => {
    if (!open) return;

    const onClick = (event: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(event.target as Node)
      ) {
        close();
      }
    };

    const onResize = () => calcPos();

    document.addEventListener("mousedown", onClick);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", calcPos, true);

    return () => {
      document.removeEventListener("mousedown", onClick);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", calcPos, true);
    };
  }, [open, close, calcPos]);

  useEffect(() => {
    if (!open) return;
    const node = menuRef.current?.querySelector<HTMLElement>(
      `[data-index="${highlighted}"]`
    );
    node?.scrollIntoView({ block: "nearest" });
  }, [open, highlighted]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId.current : undefined}
        aria-activedescendant={open ? `${listId.current}-${highlighted}` : undefined}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onTriggerKeyDown}
        className={`flex w-full items-center justify-between gap-2 rounded-md border border-rule bg-white px-3 py-2 text-left text-body text-ink-900 outline-hidden transition duration-150 ease-out-quart hover:border-ink-300 focus:border-accent-400 focus:ring-2 focus:ring-accent-500/20 ${className}`}
      >
        <span className="truncate">{selectedLabel}</span>
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`shrink-0 text-ink-400 transition-transform duration-150 ease-out-quart ${
            open ? "rotate-180" : ""
          }`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={listId.current}
              role="listbox"
              tabIndex={-1}
              style={{
                position: "fixed",
                top: pos.top,
                left: pos.left,
                width: pos.width,
                maxHeight: OLD_MENU_MAX_HEIGHT,
                zIndex: 60,
              }}
              className="animate-toast-in overflow-auto scroll-thin rounded-lg border border-rule bg-white py-1 shadow-pop"
            >
              {options.map((option, index) => {
                const selected = option.value === value;
                const active = index === highlighted;
                return (
                  <button
                    key={String(option.value)}
                    id={`${listId.current}-${index}`}
                    data-index={index}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setHighlighted(index)}
                    onClick={() => commit(index)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-body transition-colors duration-100 ${
                      active
                        ? "bg-accent-50 font-medium text-accent-800"
                        : "text-ink-700"
                    }`}
                  >
                    <span className="truncate">{option.label}</span>
                    {selected ? (
                      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M3 8.5l3.5 3.5L13 4.5" />
                      </svg>
                    ) : null}
                  </button>
                );
              })}
            </div>,
            document.body
          )
        : null}
    </>
  );
}

const CATEGORY_OPTIONS = [
  { value: "Electrical", label: "Electrical" },
  { value: "Plumbing", label: "Plumbing" },
] as const;

describe("Select default markup parity (rc3 C8)", () => {
  it("keeps the old markup byte-identical for a plain select", () => {
    const props = {
      value: "Electrical",
      options: CATEGORY_OPTIONS,
      onChange: () => {},
    };
    expect(renderToString(<Select {...props} />)).toBe(
      renderToString(<OldSelect {...props} />),
    );
  });

  it("keeps the old markup byte-identical with className and ariaLabel", () => {
    const props = {
      value: "Plumbing",
      options: CATEGORY_OPTIONS,
      onChange: () => {},
      className: "font-mono",
      ariaLabel: "Business category",
    };
    expect(renderToString(<Select {...props} />)).toBe(
      renderToString(<OldSelect {...props} />),
    );
  });

  it("keeps the old markup byte-identical with a numeric value and no matching option", () => {
    const props = {
      value: 7,
      options: [
        { value: 1, label: "One" },
        { value: 2, label: "Two" },
      ],
      onChange: () => {},
      ariaLabel: "Tax zone",
    };
    expect(renderToString(<Select {...props} />)).toBe(
      renderToString(<OldSelect {...props} />),
    );
  });
});

describe("Select invalid state (rc3 C8)", () => {
  it("marks the trigger invalid, wires describedby and renders the message with a warning icon", () => {
    const html = renderToString(
      <Select
        value=""
        options={CATEGORY_OPTIONS}
        onChange={() => {}}
        ariaLabel="Business category"
        invalid
        errorMessage="Choose a business category before Final Save."
      />,
    );
    expect(html).toContain('data-invalid-field="Business category"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("border-danger-400");
    expect(html).toContain("focus:ring-danger-400/30");
    expect(html).toContain("text-caption text-danger-600");
    expect(html).toContain("Choose a business category before Final Save.");
    expect(html).toContain("<svg");
    const describedBy = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`id="${describedBy}"`);
  });

  it("honours a caller-supplied errorId", () => {
    const html = renderToString(
      <Select
        value="Electrical"
        options={CATEGORY_OPTIONS}
        onChange={() => {}}
        ariaLabel="Business category"
        invalid
        errorMessage="Bad category."
        errorId="category-error"
      />,
    );
    expect(html).toContain('id="category-error"');
    expect(html).toContain('aria-describedby="category-error"');
  });
});
