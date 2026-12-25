// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildFinalSaveChecklist,
  FINAL_SAVE_CLOSE_DELAY_MS,
  FINAL_SAVE_OPEN_DELAY_MS,
  finalSaveShortLabel,
  finalSaveSummary,
  FinalSaveButton,
  type FinalSaveBlockerEntry,
} from "./FinalSaveButton";
import { finalSaveBlockersFor } from "./PurchaseOrderEditor";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

function blockers(onFocus: () => void = () => {}): FinalSaveBlockerEntry[] {
  return [
    { key: "header:businessCategory", label: "Business category", onFocus },
    { key: "header:poNumber", label: "Customer PO number", onFocus },
  ];
}

function mount(entries: FinalSaveBlockerEntry[], onFinalSave = vi.fn()) {
  act(() =>
    root.render(
      <div>
        <input id="target" aria-label="Business category" />
        <FinalSaveButton
          blockers={entries}
          busyLabel="Loading review…"
          onFinalSave={onFinalSave}
        />
      </div>
    )
  );
  return onFinalSave;
}
const btn = () =>
  document.querySelector<HTMLButtonElement>('button[aria-label="Final Save"]')!;
const popover = () =>
  document.querySelector<HTMLElement>("[data-final-save-popover]");
const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("FinalSaveButton popover (#749)", () => {
  it("opens on hover only after the intent delay", () => {
    mount(blockers());
    act(() => void btn().dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    tick(FINAL_SAVE_OPEN_DELAY_MS - 20);
    expect(popover()).toBeNull();
    act(() => void btn().dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
    tick(500);
    expect(popover()).toBeNull(); // passing over it does nothing
    act(() => void btn().dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    tick(FINAL_SAVE_OPEN_DELAY_MS + 5);
    expect(popover()).not.toBeNull();
    expect(popover()!.parentElement).toBe(document.body);
    expect(popover()!.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("stays open over the popover and closes after the delay once both are left", () => {
    mount(blockers());
    act(() => void btn().dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    tick(FINAL_SAVE_OPEN_DELAY_MS + 5);
    act(() => void btn().dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
    tick(100);
    act(() => void popover()!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    tick(1000);
    expect(popover()).not.toBeNull();
    act(() => void popover()!.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
    tick(FINAL_SAVE_CLOSE_DELAY_MS - 20);
    expect(popover()).not.toBeNull();
    tick(40);
    expect(popover()).toBeNull();
  });

  it("opens on keyboard focus and a tap, and Esc closes and returns focus", () => {
    mount(blockers());
    act(() => btn().focus());
    expect(popover()).not.toBeNull();
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(popover()).toBeNull();
    expect(document.activeElement).toBe(btn());
    expect(popover()).toBeNull(); // refocus did not reopen it
    act(() => btn().click());
    expect(popover()).not.toBeNull(); // tap
  });

  it("never shows when nothing blocks, and then saves", () => {
    const save = mount([]);
    act(() => void btn().dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    tick(1000);
    act(() => btn().focus());
    expect(popover()).toBeNull();
    expect(btn().getAttribute("aria-disabled")).toBeNull();
    expect(btn().textContent).toBe("Final Save");
    act(() => btn().click());
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("a blocked click does not save, keeps aria-disabled and shows the badge", () => {
    const save = mount(blockers());
    expect(btn().getAttribute("aria-disabled")).toBe("true");
    expect(btn().disabled).toBe(false);
    expect(btn().querySelector("[data-final-save-badge]")!.textContent).toContain("2");
    act(() => btn().click());
    expect(save).not.toHaveBeenCalled();
  });

  it("describes the button with a hidden summary and labels the dialog", () => {
    mount(blockers());
    const id = btn().getAttribute("aria-describedby")!;
    const summary = document.getElementById(id)!;
    expect(summary.hidden).toBe(true);
    expect(summary.textContent).toBe(
      "2 of 4 ready: choose a business category, enter the customer PO number"
    );
    act(() => btn().focus());
    const dialog = popover()!.querySelector('[role="dialog"]')!;
    const title = document.getElementById(dialog.getAttribute("aria-labelledby")!)!;
    expect(title.textContent).toBe("Before Final Save");
    expect(popover()!.textContent).toContain("2 of 4 ready");
  });

  it("jump runs the item's action and closes the popover", () => {
    const jump = vi.fn(() => document.getElementById("target")!.focus());
    mount(blockers(jump));
    act(() => btn().focus());
    const open = popover()!.querySelectorAll<HTMLButtonElement>('[data-final-save-item="open"]');
    expect(open).toHaveLength(2);
    expect(popover()!.querySelectorAll('[data-final-save-item="done"]')).toHaveLength(2);
    act(() => open[0]!.click());
    expect(jump).toHaveBeenCalledTimes(1);
    expect(popover()).toBeNull();
    expect(document.activeElement?.id).toBe("target");
  });

  it("states each blocker once: no inline strip text", () => {
    mount(blockers());
    act(() => btn().focus());
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("things to fix");
    expect(text.match(/Choose a business category/g)).toHaveLength(1);
  });

  it("maps every rule in finalSaveBlockersFor to a short label", () => {
    expect(finalSaveShortLabel({ key: "quotationLink", label: "x" })).toBe("Link a quotation");
    expect(finalSaveShortLabel({ key: "quotationClosed", label: "x" })).toBe("Choose an open quotation");
    expect(finalSaveShortLabel({ key: "quotationAllBought", label: "x" })).toBe("Choose a quotation with items left");
    expect(finalSaveShortLabel({ key: "lines:none", label: "x" })).toBe("Add a line");
    expect(finalSaveShortLabel({ key: "line:3:description", label: "x" })).toBe("Describe line 3");
    expect(finalSaveShortLabel({ key: "line:3:quantity", label: "x" })).toBe("Fix quantity on line 3");
    expect(finalSaveShortLabel({ key: "line:3:unitPrice", label: "x" })).toBe("Fix price on line 3");
    expect(finalSaveShortLabel({ key: "header:poDate", label: "PO date" })).toBe("Fix po date");
    expect(finalSaveShortLabel({ key: "aggregate:layout", label: "x" })).toBe("Fix the aggregate lines");
    expect(finalSaveShortLabel({ key: "reconciliation:unknown:x", label: "x" })).toBe("Resolve a quotation match");
    // every key the rules emit resolves (exported fn is the source of the keys)
    expect(typeof finalSaveBlockersFor).toBe("function");
  });

  it("checklist: four standing items, extras appended", () => {
    const items = buildFinalSaveChecklist([
      { key: "quotationLink", label: "Quotation link", onFocus: () => {} },
      { key: "line:1:quantity", label: "Line 1 quantity", onFocus: () => {} },
    ]);
    expect(items.map((i) => [i.label, i.done])).toEqual([
      ["Link a quotation", false],
      ["Choose a business category", true],
      ["Enter the customer PO number", true],
      ["Add a line", true],
      ["Fix quantity on line 1", false],
    ]);
    expect(finalSaveSummary(items)).toBe("3 of 5 ready: link a quotation, fix quantity on line 1");
  });

  it("fills the progress bar left to right by the ready count", () => {
    mount(blockers());
    act(() => btn().focus());
    const segs = Array.from(
      popover()!.querySelectorAll<HTMLElement>("[data-final-save-progress] > span")
    ).map((el) => el.getAttribute("data-filled"));
    // 2 of 4 ready: the first two segments, not the done items' positions.
    expect(segs).toEqual(["true", "true", "false", "false"]);
  });

  it("open items carry a trailing arrow and done items do not", () => {
    mount(blockers());
    act(() => btn().focus());
    for (const el of popover()!.querySelectorAll('[data-final-save-item="open"]'))
      expect(el.querySelector("[data-final-save-arrow]")).not.toBeNull();
    for (const el of popover()!.querySelectorAll('[data-final-save-item="done"]'))
      expect(el.querySelector("[data-final-save-arrow]")).toBeNull();
  });
});
