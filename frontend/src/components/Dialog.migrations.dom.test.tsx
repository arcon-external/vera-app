// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PurchaseOrderConflictPrompt } from "./PurchaseOrderConflictPrompt";
import { PurchaseOrderDiscardPrompt } from "./PurchaseOrderEditor";
import { PurchaseOrderDocumentPanelView } from "./PurchaseOrderDocumentPanel";
import { QuotationCloseDialog } from "./QuotationCloseDialog";

// #731: the five confirmations share one shell, so they share one contract:
// right-aligned footer, the safe action first and focused, the destructive
// primary filled, Escape = the safe choice.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function escape() {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    );
  });
}
function footerButtons(): HTMLButtonElement[] {
  const panel = document.querySelector('[role="alertdialog"],[role="dialog"]')!;
  return Array.from(panel.querySelectorAll<HTMLButtonElement>("button"));
}

describe("migrated confirmations share the shell (#731)", () => {
  it("discard: Keep editing is focused, Discard is the filled danger primary, Esc keeps", () => {
    const keep = vi.fn();
    act(() =>
      root.render(<PurchaseOrderDiscardPrompt onKeepEditing={keep} onDiscard={() => undefined} />)
    );
    const [first, last] = footerButtons();
    expect(first.getAttribute("aria-label")).toBe("Keep editing");
    expect(document.activeElement).toBe(first);
    expect(last.getAttribute("aria-label")).toBe("Discard changes");
    expect(last.className).toContain("bg-danger-600");
    escape();
    expect(keep).toHaveBeenCalledTimes(1);
  });

  it("conflict: Cancel first and focused; Overwrite is filled danger, correction is primary", () => {
    const conflict = {
      CurrentState: "draft",
      CurrentVersion: 5,
      UpdatedBy: 9,
      UpdatedByName: "Budi",
      UpdatedAt: "2026-10-21T10:15:00+07:00",
    };
    const cancel = vi.fn();
    act(() =>
      root.render(
        <PurchaseOrderConflictPrompt
          conflict={conflict}
          overwriting={false}
          onCancel={cancel}
          onCorrectSaved={() => undefined}
          onOverwrite={() => undefined}
        />
      )
    );
    const [first, last] = footerButtons();
    expect(document.activeElement).toBe(first);
    expect(last.getAttribute("aria-label")).toBe("Overwrite");
    expect(last.className).toContain("bg-danger-600");
    escape();
    expect(cancel).toHaveBeenCalledTimes(1);

    act(() =>
      root.render(
        <PurchaseOrderConflictPrompt
          conflict={{ ...conflict, CurrentState: "saved" }}
          overwriting={false}
          savedTransition
          onCancel={() => undefined}
          onCorrectSaved={() => undefined}
          onOverwrite={() => undefined}
        />
      )
    );
    const saved = footerButtons();
    expect(saved[saved.length - 1].className).toContain("bg-accent-700");
  });

  it("close quotation: the reason field is focused and a scrim click cancels", () => {
    const cancel = vi.fn();
    act(() =>
      root.render(
        <QuotationCloseDialog
          open
          isAdmin
          quotationNumber="1502260007"
          pending={false}
          error={null}
          onCancel={cancel}
          onConfirm={() => undefined}
        />
      )
    );
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close reason");
    expect(document.querySelector('[role="dialog"]')?.getAttribute("aria-label")).toBe(
      "Close quotation 1502260007"
    );
    act(() => document.querySelector<HTMLElement>('[role="presentation"]')!.click());
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("close quotation: Escape does nothing while the request is in flight", () => {
    const cancel = vi.fn();
    act(() =>
      root.render(
        <QuotationCloseDialog
          open
          isAdmin
          quotationNumber="1502260007"
          pending
          error={null}
          onCancel={cancel}
          onConfirm={() => undefined}
        />
      )
    );
    escape();
    expect(cancel).not.toHaveBeenCalled();
  });

  it("PDF removal is a modal alertdialog with Keep PDF focused first", () => {
    const cancel = vi.fn();
    act(() =>
      root.render(
        <PurchaseOrderDocumentPanelView
          state={
            {
              Document: { Version: 2, FileName: "po.pdf", SizeBytes: 10 },
              Versions: [],
            } as never
          }
          pendingRemoval
          onChooseFile={() => undefined}
          onView={() => undefined}
          onRemove={() => undefined}
          onConfirmRemove={() => undefined}
          onCancelRemove={cancel}
        />
      )
    );
    const dialog = document.querySelector('[role="alertdialog"]');
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    const [keep, remove] = footerButtons();
    expect(document.activeElement).toBe(keep);
    expect(remove.className).toContain("bg-danger-600");
    escape();
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
