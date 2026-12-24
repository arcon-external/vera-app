// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MatchCandidate } from "../poSourceMatch";
import {
  PurchaseOrderLineMatch,
  type LineMatchOption,
  type PurchaseOrderLineMatchProps,
} from "./PurchaseOrderLineMatch";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(props: PurchaseOrderLineMatchProps): void {
  act(() => root.render(<PurchaseOrderLineMatch {...props} />));
}

const OPTIONS: LineMatchOption[] = [
  { ref: "3.1", label: "3.1", description: "Cable tray", claimedByLine: null },
  { ref: "3.2", label: "3.2", description: "Junction box", claimedByLine: 4 },
  { ref: "4", label: "4", description: "Panel", claimedByLine: null },
];

function buttonByLabel(name: string): HTMLButtonElement {
  const match = host.querySelector<HTMLButtonElement>(
    `button[aria-label="${name}"]`
  );
  if (match === null) throw new Error(`no button with accessible name ${name}`);
  return match;
}

function buttonByText(name: string): HTMLButtonElement {
  const match = Array.from(host.querySelectorAll("button")).find(
    (candidate) => (candidate.textContent ?? "").trim() === name
  );
  if (match === undefined) throw new Error(`no button named ${name}`);
  return match;
}

function dispatchKey(
  target: Element,
  key: string,
  init: KeyboardEventInit = {}
): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      })
    );
  });
}

describe("PurchaseOrderLineMatch state badges", () => {
  it("renders a matched manual badge without the auto label", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "manual" },
    });
    const rootEl = host.querySelector('[data-line-match="matched"]');
    expect(rootEl?.textContent).toContain("Quotation 3.1");
    expect(rootEl?.textContent).not.toContain("auto");
    expect(host.textContent).toContain("Quotation 3.1");
  });

  it("adds the auto label and tooltip for an automatically matched line", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "auto" },
    });
    expect(host.textContent).toContain("Quotation 3.1");
    expect(host.textContent).toContain("auto");
    const label = host.querySelector<HTMLElement>(
      '[title="Matched automatically by description and unit"]'
    );
    expect(label).not.toBeNull();
  });

  it("renders the extra expense badge with the internal amber ramp and tooltip", () => {
    render({ lineLabel: "Line 3", state: { kind: "extra" } });
    const badge = host.querySelector('[data-line-match="extra"]');
    expect(badge?.textContent).toContain("Extra expense");
    const tipped = host.querySelector<HTMLElement>(
      '[title="Not on the quotation — counts as an extra expense in Reports"]'
    );
    expect(tipped).not.toBeNull();
    expect(tipped?.querySelector(".bg-internal-50")).not.toBeNull();
  });

  it("renders the legacy badge", () => {
    render({ lineLabel: "Line 3", state: { kind: "legacy" } });
    expect(
      host.querySelector('[data-line-match="legacy"]')?.textContent
    ).toContain("Legacy line — no quotation match");
  });

  it("renders the unknown reference badge and asks to choose a match when options exist", () => {
    const onChoose = vi.fn();
    render({
      lineLabel: "Line 3",
      state: { kind: "unknown", ref: "9.9" },
      options: OPTIONS,
      onChoose,
    });
    expect(
      host.querySelector('[data-line-match="unknown"]')?.textContent
    ).toContain("Unknown reference 9.9");
    expect(host.textContent).toContain("Choose a match");
    const trigger = buttonByLabel("Quotation match for Line 3");
    expect(trigger.className).toContain("border-danger-400");
  });

  it("renders duplicate badges naming one or several claiming lines", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "duplicate", ref: "3.1", otherLines: [4] },
    });
    expect(host.textContent).toContain("Quotation 3.1 is also on line 4");

    render({
      lineLabel: "Line 3",
      state: { kind: "duplicate", ref: "3.1", otherLines: [4, 6] },
    });
    expect(host.textContent).toContain("Quotation 3.1 is also on lines 4 and 6");
  });

  it("renders the read-only legacy discount badge with its tooltip", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "extra" },
      legacyDiscountPercent: 5,
    });
    expect(host.textContent).toContain("Legacy row discount 5%");
    expect(
      host.querySelector<HTMLElement>(
        '[title="Recorded before row discounts were retired; kept unchanged"]'
      )
    ).not.toBeNull();
  });

  it("renders only badges in read-only mode (no options)", () => {
    const onChoose = vi.fn();
    const onAcceptSuggestion = vi.fn();
    render({
      lineLabel: "Line 3",
      state: { kind: "extra" },
      variance: ["Price 5% below quotation"],
      suggestion: { ref: "3.1", score: 0.9, reason: "description" },
      ambiguous: [{ ref: "3.1", score: 1, reason: "exact" }],
      justAutoMatched: true,
      legacyDiscountPercent: 5,
      onChoose,
      onAcceptSuggestion,
    });
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(host.textContent).toContain("Extra expense");
    expect(host.textContent).toContain("Legacy row discount 5%");
    expect(host.textContent).toContain("Price 5% below quotation");
    expect(host.textContent).not.toContain("Match to Quotation");
    expect(host.textContent).not.toContain("Choose match");
    expect(host.textContent).not.toContain("Matched to Quotation");
  });
});

describe("PurchaseOrderLineMatch picker", () => {
  it("opens a picker listing extra first, leaves with claimed ones disabled and suffixed", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "manual" },
      options: OPTIONS,
      onChoose: vi.fn(),
    });
    const trigger = buttonByLabel("Quotation match for Line 3");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.textContent).toContain("Quotation match");

    act(() => trigger.click());
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const options = Array.from(host.querySelectorAll('[role="option"]'));
    expect(options.map((option) => option.textContent?.trim())).toEqual([
      "Extra line (no quotation match)",
      "3.1 — Cable tray",
      "3.2 — Junction box — used on line 4",
      "4 — Panel",
    ]);
    expect(options[0].getAttribute("aria-selected")).toBe("false");
    expect(options[1].getAttribute("aria-selected")).toBe("true");
    expect((options[2] as HTMLButtonElement).disabled).toBe(true);
    expect(options[2].getAttribute("aria-disabled")).toBe("true");
  });

  it("chooses a leaf via onChoose and closes the picker", () => {
    const onChoose = vi.fn();
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "manual" },
      options: OPTIONS,
      onChoose,
    });
    act(() => buttonByLabel("Quotation match for Line 3").click());
    const leaf = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="option"]')).find(
      (option) => (option.textContent ?? "").includes("4 — Panel")
    );
    expect(leaf).toBeDefined();
    act(() => leaf?.click());
    expect(onChoose).toHaveBeenCalledWith("4");
    expect(host.querySelector('[role="listbox"]')).toBeNull();
  });

  it("chooses the extra line option and calls onChoose(null)", () => {
    const onChoose = vi.fn();
    render({
      lineLabel: "Sub-item 2 of line 3",
      state: { kind: "extra" },
      options: OPTIONS,
      onChoose,
    });
    act(() => buttonByLabel("Quotation match for Sub-item 2 of line 3").click());
    const extra = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="option"]'))[0];
    expect(extra.getAttribute("aria-selected")).toBe("true");
    act(() => extra.click());
    expect(onChoose).toHaveBeenCalledWith(null);
  });

  it("marks the current ref selected and closes on Escape", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "4", origin: "manual" },
      options: OPTIONS,
      onChoose: vi.fn(),
    });
    const trigger = buttonByLabel("Quotation match for Line 3");
    act(() => trigger.click());
    const options = Array.from(host.querySelectorAll('[role="option"]'));
    const selected = options.find(
      (option) => option.getAttribute("aria-selected") === "true"
    );
    expect(selected?.textContent).toContain("4 — Panel");
    dispatchKey(host.querySelector('[role="listbox"]') ?? trigger, "Escape");
    expect(host.querySelector('[role="listbox"]')).toBeNull();
  });
});

const MANY_OPTIONS: LineMatchOption[] = Array.from({ length: 10 }, (_, i) => ({
  ref: String(i + 1),
  label: String(i + 1),
  description: `Item ${i + 1} ${i % 2 === 0 ? "cable" : "panel"}`,
  claimedByLine: null,
}));

function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function optionsText(): string[] {
  return Array.from(host.querySelectorAll('[role="option"]')).map(
    (option) => (option.textContent ?? "").trim()
  );
}

describe("PurchaseOrderLineMatch picker filtering and keyboard", () => {
  it("shows a type-to-filter search above 8 options and filters by description or ref", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "extra" },
      options: MANY_OPTIONS,
      onChoose: vi.fn(),
    });
    expect(host.querySelector("input")).toBeNull();
    act(() => buttonByLabel("Quotation match for Line 3").click());
    const input = host.querySelector<HTMLInputElement>(
      'input[aria-label="Filter quotation matches for Line 3"]'
    );
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);

    if (input === null) return;
    typeInto(input, "panel");
    const filteredByDescription = optionsText();
    expect(filteredByDescription).toContain("2 — Item 2 panel");
    expect(filteredByDescription).toContain("10 — Item 10 panel");
    expect(filteredByDescription).not.toContain("1 — Item 1 cable");

    typeInto(input, "3");
    expect(optionsText()).toContain("3 — Item 3 cable");
    expect(optionsText()).not.toContain("1 — Item 1 cable");
  });

  it("does not show a search input at 8 options or fewer", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "manual" },
      options: OPTIONS,
      onChoose: vi.fn(),
    });
    act(() => buttonByLabel("Quotation match for Line 3").click());
    expect(host.querySelector("input")).toBeNull();
  });

  it("opens with Enter and Space, moves with arrows skipping disabled, and commits with Enter", () => {
    const onChoose = vi.fn();
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "manual" },
      options: OPTIONS,
      onChoose,
    });
    const trigger = buttonByLabel("Quotation match for Line 3");
    dispatchKey(trigger, "Enter");
    expect(host.querySelector('[role="listbox"]')).not.toBeNull();
    expect(document.activeElement).toBe(host.querySelector('[role="listbox"]'));
    dispatchKey(host.querySelector('[role="listbox"]') ?? trigger, "Escape");
    expect(host.querySelector('[role="listbox"]')).toBeNull();

    dispatchKey(trigger, " ");
    expect(host.querySelector('[role="listbox"]')).not.toBeNull();
    const listbox = host.querySelector('[role="listbox"]') ?? trigger;
    // Selected 3.1 (index 1) is active; ArrowDown skips disabled 3.2.
    expect(listbox.getAttribute("aria-activedescendant")).toBe(
      `${listbox.id}-opt-1`
    );
    dispatchKey(listbox, "ArrowDown");
    expect(listbox.getAttribute("aria-activedescendant")).toBe(
      `${listbox.id}-opt-3`
    );
    dispatchKey(listbox, "ArrowUp");
    expect(listbox.getAttribute("aria-activedescendant")).toBe(
      `${listbox.id}-opt-1`
    );
    dispatchKey(listbox, "ArrowUp");
    expect(listbox.getAttribute("aria-activedescendant")).toBe(
      `${listbox.id}-opt-0`
    );
    dispatchKey(listbox, "ArrowDown");
    dispatchKey(listbox, "Enter");
    expect(onChoose).toHaveBeenCalledWith("3.1");
    expect(host.querySelector('[role="listbox"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on Escape and returns focus to the trigger", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "manual" },
      options: OPTIONS,
      onChoose: vi.fn(),
    });
    const trigger = buttonByLabel("Quotation match for Line 3");
    act(() => trigger.click());
    dispatchKey(host.querySelector('[role="listbox"]') ?? trigger, "Escape");
    expect(host.querySelector('[role="listbox"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("PurchaseOrderLineMatch suggestion, ambiguity and auto-match chips", () => {
  it("shows the suggestion with reason tooltip and fires Match / Dismiss", () => {
    const onAcceptSuggestion = vi.fn();
    const onDismissSuggestion = vi.fn();
    render({
      lineLabel: "Line 3",
      state: { kind: "extra" },
      options: OPTIONS,
      suggestion: { ref: "3.1", score: 0.9, reason: "description" },
      onAcceptSuggestion,
      onDismissSuggestion,
    });
    const chip = host.querySelector<HTMLElement>(
      '[title="Same description, different unit"]'
    );
    expect(chip?.textContent).toContain("Match to Quotation 3.1?");
    act(() => buttonByText("Match").click());
    expect(onAcceptSuggestion).toHaveBeenCalledTimes(1);
    act(() => buttonByText("Dismiss").click());
    expect(onDismissSuggestion).toHaveBeenCalledTimes(1);
  });

  it("uses the similar-description tooltip and hides the suggestion when not extra", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "extra" },
      options: OPTIONS,
      suggestion: { ref: "4", score: 0.8, reason: "similar" },
    });
    expect(
      host.querySelector('[title="Similar description"]')?.textContent
    ).toContain("Match to Quotation 4?");

    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "manual" },
      options: OPTIONS,
      suggestion: { ref: "4", score: 0.8, reason: "similar" },
    });
    expect(host.textContent).not.toContain("Match to Quotation");
  });

  it("opens the picker filtered to the ambiguous candidates", () => {
    const ambiguous: MatchCandidate[] = [
      { ref: "3.1", score: 1, reason: "exact" },
      { ref: "4", score: 1, reason: "exact" },
    ];
    render({
      lineLabel: "Line 3",
      state: { kind: "extra" },
      options: OPTIONS,
      ambiguous,
      onChoose: vi.fn(),
    });
    const chip = buttonByText("Choose match (2 candidates)");
    act(() => chip.click());
    const texts = optionsText();
    expect(texts).toEqual([
      "Extra line (no quotation match)",
      "3.1 — Cable tray",
      "4 — Panel",
    ]);
    expect(texts.join(" ")).not.toContain("Junction box");
  });

  it("shows the just auto-matched chip with polite live announcement and Undo", () => {
    const onUndoAutoMatch = vi.fn();
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "auto" },
      options: OPTIONS,
      justAutoMatched: true,
      onUndoAutoMatch,
    });
    const live = host.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toContain("Matched to Quotation 3.1");
    act(() => buttonByText("Undo").click());
    expect(onUndoAutoMatch).toHaveBeenCalledTimes(1);
  });

  it("hides the auto-match chip when not just auto-matched", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "auto" },
      options: OPTIONS,
    });
    expect(host.textContent).not.toContain("Matched to Quotation");
    expect(host.textContent).not.toContain("Undo");
  });

  it("renders variance chips after the state badge", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "manual" },
      variance: ["Price 5% below quotation", "Quantity differs"],
    });
    const rootEl = host.querySelector('[data-line-match="matched"]');
    expect(rootEl?.textContent).toContain("Quotation 3.1");
    expect(rootEl?.textContent).toContain("Price 5% below quotation");
    expect(rootEl?.textContent).toContain("Quantity differs");
    expect(rootEl?.textContent?.indexOf("Price 5%")).toBeGreaterThan(
      rootEl?.textContent?.indexOf("Quotation 3.1") ?? -1
    );
  });
});
