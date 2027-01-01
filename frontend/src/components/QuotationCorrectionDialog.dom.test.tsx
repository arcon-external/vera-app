import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  QUOTATION_CORRECTION_REASON_MAX,
  QuotationCorrectionDialog,
  correctionReasonError,
} from "./QuotationCorrectionDialog";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

function dialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

function button(label: string): HTMLButtonElement {
  const scope = dialog() ?? container;
  const element = Array.from(scope.querySelectorAll("button")).find(
    (candidate) =>
      candidate.getAttribute("aria-label") === label ||
      candidate.textContent?.trim() === label
  );
  if (element === undefined) throw new Error(`no button labelled "${label}"`);
  return element;
}

function textarea(): HTMLTextAreaElement {
  const element = document.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Correction reason"]'
  );
  if (element === null) throw new Error("the correction reason textarea is not rendered");
  return element;
}

function type(value: string): void {
  const field = textarea();
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value"
  )?.set;
  setter?.call(field, value);
  act(() => {
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

interface HarnessProps {
  pending?: boolean;
  error?: string | null;
  onConfirm?: (reason: string) => Promise<void> | void;
}

function Harness({
  pending = false,
  error = null,
  onConfirm = () => {},
}: HarnessProps) {
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  return (
    <QuotationCorrectionDialog
      open={open}
      quotationNumber="1502260002"
      revision={2}
      pending={pending || busy}
      error={error}
      onCancel={() => setOpen(false)}
      onConfirm={(reason) => {
        setBusy(true);
        void (async () => {
          try {
            await onConfirm(reason);
          } finally {
            setBusy(false);
          }
        })();
      }}
    />
  );
}

describe("QuotationCorrectionDialog", () => {
  it("explains in-place replacement and accepts an optional trimmed reason", () => {
    const onConfirm = vi.fn();
    act(() => root.render(<Harness onConfirm={onConfirm} />));

    expect(dialog()).not.toBeNull();
    expect(container.textContent).toContain("Correct Revision 02 in place?");
    expect(container.textContent).toContain("stays revision 02");
    expect(container.textContent).toContain("no new revision number is created");
    expect(container.textContent).toContain("Superseded");
    expect(button("Correct Rev 02").disabled).toBe(false);
    type("  fix transposed unit price  ");
    act(() => button("Correct Rev 02").click());
    expect(onConfirm).toHaveBeenCalledWith("fix transposed unit price");
  });

  it("accepts an empty reason and cancels without confirming", async () => {
    const onConfirm = vi.fn();
    act(() => root.render(<Harness onConfirm={onConfirm} />));
    act(() => button("Correct Rev 02").click());
    expect(onConfirm).toHaveBeenCalledWith("");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    onConfirm.mockClear();
    act(() => button("Cancel correcting the quotation").click());
    expect(onConfirm).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("bounds the reason at 500 code points and blocks confirm beyond it", () => {
    act(() => root.render(<Harness />));
    type("界".repeat(QUOTATION_CORRECTION_REASON_MAX));
    expect(button("Correct Rev 02").disabled).toBe(false);
    type("界".repeat(QUOTATION_CORRECTION_REASON_MAX + 1));
    expect(button("Correct Rev 02").disabled).toBe(true);
    expect(container.textContent).toContain("500");
  });

  it("shows pending and server errors without losing the reason", async () => {
    let settle: (() => void) | null = null;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        })
    );
    act(() => root.render(<Harness onConfirm={onConfirm} />));
    type("reason");
    act(() => button("Correct Rev 02").click());
    expect(button("Correct Rev 02").disabled).toBe(true);
    expect(button("Correct Rev 02").textContent).toContain("Correcting…");
    await act(async () => {
      settle?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    act(() =>
      root.render(
        <Harness
          error="This revision is referenced by purchase orders; issue a new revision instead"
          pending={false}
        />
      )
    );
    type("reason");
    expect(container.textContent).toContain(
      "This revision is referenced by purchase orders; issue a new revision instead"
    );
    expect(textarea().value).toBe("reason");
  });
});

describe("correctionReasonError", () => {
  it("allows empty and at-most-500 code points", () => {
    expect(correctionReasonError("")).toBeNull();
    expect(correctionReasonError("界".repeat(QUOTATION_CORRECTION_REASON_MAX))).toBeNull();
    expect(
      correctionReasonError("界".repeat(QUOTATION_CORRECTION_REASON_MAX + 1))
    ).toContain("500");
  });
});
