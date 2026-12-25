// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MatchCandidate } from "../poSourceMatch";
import {
  PurchaseOrderLineMatch,
  pickerPlacement,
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
  function statusChip(): HTMLElement {
    const chip = host.querySelector<HTMLElement>("[data-match-chip]");
    if (chip === null) throw new Error("no status chip rendered");
    return chip;
  }

  it("renders a matched manual status chip without the auto label or a picker", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "manual" },
    });
    const rootEl = host.querySelector('[data-line-match="matched"]');
    expect(rootEl?.textContent).toContain("Quotation 3.1");
    expect(rootEl?.textContent).not.toContain("auto");
    const chip = statusChip();
    expect(chip.tagName).toBe("SPAN");
    expect(chip.textContent).toContain("✓");
    expect(chip.className).toContain("h-6");
    expect(chip.className).toContain("text-caption");
    expect(chip.className).not.toContain("uppercase");
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(host.textContent).not.toContain("Quotation match");
    expect(host.textContent).not.toContain("▾");
  });

  it("keeps the auto marker inside the matched chip with its tooltip", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "auto" },
    });
    const chip = statusChip();
    expect(chip.textContent).toContain("Quotation 3.1");
    expect(chip.textContent).toContain("auto");
    const label = chip.querySelector<HTMLElement>(
      '[title="Matched automatically by description and unit"]'
    );
    expect(label).not.toBeNull();
    expect(label?.textContent).toContain("✦");
  });

  it("renders the extra expense chip with the internal amber ramp and tooltip", () => {
    render({ lineLabel: "Line 3", state: { kind: "extra" } });
    const chip = statusChip();
    expect(chip.textContent).toContain("Extra expense");
    expect(chip.getAttribute("title")).toBe(
      "Not on the quotation — counts as an extra expense in Reports"
    );
    expect(chip.className).toContain("bg-internal-50");
    expect(chip.className).toContain("h-6");
    expect(chip.tagName).toBe("SPAN");
  });

  it("renders the legacy chip read-only even when options exist", () => {
    const onChoose = vi.fn();
    render({
      lineLabel: "Line 3",
      state: { kind: "legacy" },
      options: OPTIONS,
      onChoose,
    });
    const rootEl = host.querySelector('[data-line-match="legacy"]');
    expect(rootEl?.textContent).toContain("Legacy line — no quotation match");
    expect(host.querySelectorAll("button")).toHaveLength(0);
  });

  it("renders the danger status trigger chip for an unknown reference, with a tooltip naming it", () => {
    const onChoose = vi.fn();
    render({
      lineLabel: "Line 3",
      state: { kind: "unknown", ref: "9.9" },
      options: OPTIONS,
      onChoose,
    });
    const rootEl = host.querySelector('[data-line-match="unknown"]');
    expect(rootEl?.textContent).not.toContain("Unknown reference 9.9");
    const trigger = buttonByLabel("Quotation match for Line 3");
    expect(trigger.textContent).toContain("Choose a match");
    expect(trigger.getAttribute("title")).toBe("Unknown reference 9.9");
    expect(trigger.className).toContain("bg-danger-50");
    expect(trigger.className).toContain("h-6");
    expect(trigger.className).not.toContain("uppercase");
  });

  it("renders the read-only unknown chip with its reference and no caret", () => {
    render({ lineLabel: "Line 3", state: { kind: "unknown", ref: "9.9" } });
    const chip = statusChip();
    expect(chip.tagName).toBe("SPAN");
    expect(chip.textContent).toBe("Unknown reference 9.9");
    expect(chip.className).toContain("bg-danger-50");
    expect(host.querySelectorAll("button")).toHaveLength(0);
  });

  it("renders duplicate status chips naming one or several claiming lines", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "duplicate", ref: "3.1", otherLines: [4] },
    });
    expect(statusChip().textContent).toContain("Quotation 3.1 · also on line 4");
    expect(statusChip().textContent).not.toContain("auto");

    render({
      lineLabel: "Line 3",
      state: { kind: "duplicate", ref: "3.1", otherLines: [4, 6] },
    });
    expect(statusChip().textContent).toContain(
      "Quotation 3.1 · also on lines 4 and 6"
    );
    expect(statusChip().className).toContain("bg-danger-50");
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
    expect(trigger.textContent).toContain("✓");
    expect(trigger.textContent).toContain("Quotation 3.1");
    expect(trigger.textContent).not.toContain("Quotation match");
    expect(trigger.className).toContain("h-6");
    expect(trigger.className).toContain("text-caption");
    expect(trigger.className).not.toContain("uppercase");

    act(() => trigger.click());
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const options = Array.from(document.querySelectorAll('[role="option"]'));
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
    const leaf = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]')).find(
      (option) => (option.textContent ?? "").includes("4 — Panel")
    );
    expect(leaf).toBeDefined();
    act(() => leaf?.click());
    expect(onChoose).toHaveBeenCalledWith("4");
    expect(document.querySelector('[role="listbox"]')).toBeNull();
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
    const extra = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]'))[0];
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
    const options = Array.from(document.querySelectorAll('[role="option"]'));
    const selected = options.find(
      (option) => option.getAttribute("aria-selected") === "true"
    );
    expect(selected?.textContent).toContain("4 — Panel");
    dispatchKey(document.querySelector('[role="listbox"]') ?? trigger, "Escape");
    expect(document.querySelector('[role="listbox"]')).toBeNull();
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
  return Array.from(document.querySelectorAll('[role="option"]')).map(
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
    expect(document.querySelector("input")).toBeNull();
    act(() => buttonByLabel("Quotation match for Line 3").click());
    const input = document.querySelector<HTMLInputElement>(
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

  it("matches whitespace tokens in any field, so \"3 cable\" finds ref 3 (#733)", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "extra" },
      options: MANY_OPTIONS,
      onChoose: vi.fn(),
    });
    act(() => buttonByLabel("Quotation match for Line 3").click());
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-label="Filter quotation matches for Line 3"]'
    );
    if (input === null) throw new Error("no search input");
    expect(input.placeholder).toBe("Reference or description");
    typeInto(input, "3 cable");
    const texts = optionsText();
    expect(texts).toContain("3 — Item 3 cable");
    expect(texts).not.toContain("4 — Item 4 panel");
    expect(document.querySelector("mark[data-search-match]")).not.toBeNull();
  });

  it("shows a compact no-match line, not buttons, for a miss (#733)", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "extra" },
      options: MANY_OPTIONS,
      onChoose: vi.fn(),
    });
    act(() => buttonByLabel("Quotation match for Line 3").click());
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-label="Filter quotation matches for Line 3"]'
    );
    if (input === null) throw new Error("no search input");
    typeInto(input, "zzz");
    expect(document.body.textContent).toContain("No matches for “zzz”.");
    expect(document.querySelector("[data-search-empty]")).toBeNull();
  });

  it("Esc clears a typed filter first, and closes the menu when the field is empty (#733)", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "extra" },
      options: MANY_OPTIONS,
      onChoose: vi.fn(),
    });
    act(() => buttonByLabel("Quotation match for Line 3").click());
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-label="Filter quotation matches for Line 3"]'
    );
    if (input === null) throw new Error("no search input");
    typeInto(input, "panel");
    dispatchKey(input, "Escape");
    expect(input.value).toBe("");
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
    expect(optionsText().length).toBeGreaterThan(5);

    dispatchKey(input, "Escape");
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it("does not show a search input at 8 options or fewer", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "manual" },
      options: OPTIONS,
      onChoose: vi.fn(),
    });
    act(() => buttonByLabel("Quotation match for Line 3").click());
    expect(document.querySelector("input")).toBeNull();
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
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
    expect(document.activeElement).toBe(document.querySelector('[role="listbox"]'));
    dispatchKey(document.querySelector('[role="listbox"]') ?? trigger, "Escape");
    expect(document.querySelector('[role="listbox"]')).toBeNull();

    dispatchKey(trigger, " ");
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
    const listbox = document.querySelector('[role="listbox"]') ?? trigger;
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
    expect(document.querySelector('[role="listbox"]')).toBeNull();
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
    dispatchKey(document.querySelector('[role="listbox"]') ?? trigger, "Escape");
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("keeps the auto marker inside the trigger", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "auto" },
      options: OPTIONS,
      onChoose: vi.fn(),
    });
    const trigger = buttonByLabel("Quotation match for Line 3");
    expect(trigger.getAttribute("data-match-chip")).toBe("");
    const marker = trigger.querySelector<HTMLElement>(
      '[title="Matched automatically by description and unit"]'
    );
    expect(marker).not.toBeNull();
    expect(trigger.textContent).toContain("✦");
    expect(trigger.textContent).toContain("auto");
    expect(trigger.className).toContain("bg-success-50");
    act(() => trigger.click());
    const popover = document.querySelector<HTMLElement>(
      "[data-line-match-popover]"
    );
    expect(popover).not.toBeNull();
    expect(popover?.className).toContain("fixed");
    expect(popover?.querySelector('[role="listbox"]')).not.toBeNull();
  });

  it("uses the same status-chip trigger for extra and duplicate states", () => {
    render({
      lineLabel: "Line 3",
      state: { kind: "extra" },
      options: OPTIONS,
      onChoose: vi.fn(),
    });
    const extraTrigger = buttonByLabel("Quotation match for Line 3");
    expect(extraTrigger.textContent).toContain("Extra expense");
    expect(extraTrigger.className).toContain("bg-internal-50");

    render({
      lineLabel: "Line 3",
      state: { kind: "duplicate", ref: "3.1", otherLines: [4] },
      options: OPTIONS,
      onChoose: vi.fn(),
    });
    const duplicateTrigger = buttonByLabel("Quotation match for Line 3");
    expect(duplicateTrigger.textContent).toContain(
      "Quotation 3.1 · also on line 4"
    );
    expect(duplicateTrigger.className).toContain("bg-danger-50");
  });
});

describe("PurchaseOrderLineMatch picker placement (#747)", () => {
  function openPicker(): HTMLButtonElement {
    render({
      lineLabel: "Line 3",
      state: { kind: "matched", ref: "3.1", origin: "manual" },
      options: OPTIONS,
      onChoose: vi.fn(),
    });
    const trigger = buttonByLabel("Quotation match for Line 3");
    act(() => trigger.click());
    return trigger;
  }

  it("renders the picker on document.body, not inside the line", () => {
    openPicker();
    const popover = document.querySelector<HTMLElement>(
      "[data-line-match-popover]"
    );
    expect(popover).not.toBeNull();
    expect(popover?.parentElement).toBe(document.body);
    expect(host.contains(popover)).toBe(false);
    expect(host.querySelector('[role="listbox"]')).toBeNull();
  });

  it("flips upward when the trigger sits at the bottom of the screen", () => {
    const innerHeight = window.innerHeight;
    const rect = {
      top: innerHeight - 40,
      bottom: innerHeight - 16,
      left: 20,
      right: 120,
      width: 100,
      height: 24,
      x: 20,
      y: innerHeight - 40,
      toJSON: () => ({}),
    } as DOMRect;
    const spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(rect);
    const height = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockReturnValue(200);
    try {
      openPicker();
      const popover = document.querySelector<HTMLElement>(
        "[data-line-match-popover]"
      );
      expect(popover?.getAttribute("data-placement")).toBe("top");
      expect(popover?.style.top).toBe(`${innerHeight - 40 - 4 - 200}px`);
    } finally {
      spy.mockRestore();
      height.mockRestore();
    }
  });

  it("pickerPlacement flips only when there is no room below and room above", () => {
    const viewport = { width: 1280, height: 800 };
    const low = { top: 760, bottom: 784, left: 40, width: 120 };
    expect(pickerPlacement(low, 300, viewport)).toMatchObject({
      placement: "top",
      top: 760 - 4 - 300,
      left: 40,
      width: 360,
    });
    const high = { top: 100, bottom: 124, left: 40, width: 120 };
    expect(pickerPlacement(high, 300, viewport).placement).toBe("bottom");
    const phone = pickerPlacement(
      { top: 100, bottom: 124, left: 300, width: 120 },
      300,
      { width: 360, height: 800 }
    );
    expect(phone.width).toBe(344);
    expect(phone.left).toBe(8);
  });

  it("is at least as wide as a wide trigger", () => {
    expect(
      pickerPlacement({ top: 0, bottom: 20, left: 10, width: 500 }, 100, {
        width: 1280,
        height: 800,
      }).width
    ).toBe(500);
  });

  it("closes on Escape and returns focus to the trigger", () => {
    const trigger = openPicker();
    dispatchKey(document.querySelector('[role="listbox"]') ?? trigger, "Escape");
    expect(document.querySelector("[data-line-match-popover]")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on an outside click, but not on a click inside the popover", () => {
    openPicker();
    const popover = document.querySelector<HTMLElement>(
      "[data-line-match-popover]"
    );
    act(() => {
      popover?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(document.querySelector("[data-line-match-popover]")).not.toBeNull();
    act(() => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(document.querySelector("[data-line-match-popover]")).toBeNull();
  });

  it("closes on a page scroll or a resize", () => {
    openPicker();
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(document.querySelector("[data-line-match-popover]")).toBeNull();
    openPicker();
    act(() => {
      document.dispatchEvent(new Event("scroll"));
    });
    expect(document.querySelector("[data-line-match-popover]")).toBeNull();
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
    expect(chip?.className).toContain("h-6");
    expect(chip?.className).toContain("text-caption");
    expect(chip?.className).not.toContain("uppercase");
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
    expect(chip.className).toContain("h-6");
    expect(chip.className).toContain("text-caption");
    expect(chip.className).not.toContain("uppercase");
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
    expect(live?.className).toContain("h-6");
    expect(live?.className).toContain("text-caption");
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
