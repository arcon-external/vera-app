import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { POComparison } from "../poFinalize";
import {
  PurchaseOrderSourceCard,
  type PurchaseOrderSourceCardProps,
} from "./PurchaseOrderSourceCard";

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
  vi.restoreAllMocks();
});

async function render(
  overrides: Partial<PurchaseOrderSourceCardProps> = {}
): Promise<void> {
  const onLinkQuotation = vi.fn();
  await act(async () => {
    root.render(
      <PurchaseOrderSourceCard
        sourceState="live"
        quoteNumber="1502260007"
        sourceRevision={0}
        customerName="PT. Infineon Technologies Batam"
        lines={[{ description: "Widget" }]}
        quoteComparison={null}
        onLinkQuotation={onLinkQuotation}
        {...overrides}
      />
    );
  });
}

function card(): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    'section[aria-label="Quotation link"]'
  );
  if (found === null) throw new Error("no Quotation link card");
  return found;
}

function buttonByLabel(name: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${name}"]`
  );
  if (found === null) throw new Error(`no button aria-label="${name}"`);
  return found;
}

function emptyComparison(overrides: Partial<POComparison> = {}): POComparison {
  return {
    matched: [],
    missing: [],
    extraLineNumbers: [],
    duplicateLineNumbers: [],
    differences: [],
    suggestions: [],
    blocking: [],
    ...overrides,
  };
}

describe("PurchaseOrderSourceCard identity (#723)", () => {
  it("shows the linked quotation number, revision and customer with a Change action", async () => {
    const onLinkQuotation = vi.fn();
    await render({ onLinkQuotation });

    const source = card();
    expect(source.getAttribute("data-tutorial")).toBe("po-link");
    expect(source.textContent).toContain("Quotation");
    expect(source.textContent).toContain("1502260007");
    const revisionLine = Array.from(source.querySelectorAll("p")).find((node) =>
      node.textContent?.includes("Revision")
    );
    expect(revisionLine?.textContent).toBe(
      "Revision 0 · PT. Infineon Technologies Batam"
    );
    expect(revisionLine?.getAttribute("title")).toBe(
      "Revision 0 · PT. Infineon Technologies Batam"
    );

    const change = buttonByLabel("Change");
    expect(change.textContent).toBe("Change");
    expect(change.getAttribute("data-tutorial")).toBe("po-link-button");
    act(() => change.click());
    expect(onLinkQuotation).toHaveBeenCalledTimes(1);
    expect(document.querySelector('button[aria-label="Link quotation"]')).toBeNull();
  });

  it("shows Not linked and the Final Save requirement with a primary Link quotation action", async () => {
    const onLinkQuotation = vi.fn();
    await render({
      sourceState: "never",
      quoteNumber: "",
      sourceRevision: 0,
      customerName: "",
      onLinkQuotation,
    });

    const source = card();
    expect(source.textContent).toContain("Not linked");
    expect(source.textContent).toContain("Link a quotation before Final Save.");
    expect(source.textContent).not.toContain("The previous source was removed.");
    const link = buttonByLabel("Link quotation");
    expect(link.textContent).toBe("Link quotation");
    expect(link.getAttribute("data-tutorial")).toBe("po-link-button");
    expect(link.className).toContain("bg-accent-700");
    expect(link.disabled).toBe(false);
    act(() => link.click());
    expect(onLinkQuotation).toHaveBeenCalledTimes(1);
    expect(document.querySelector('button[aria-label="Change"]')).toBeNull();
  });

  it("names the removed former source and still asks for a new link", async () => {
    await render({
      sourceState: "former",
      quoteNumber: "",
      customerName: "",
      onLinkQuotation: undefined,
    });

    const source = card();
    expect(source.textContent).toContain("Not linked");
    expect(source.textContent).toContain("The previous source was removed.");
    expect(source.textContent).toContain("Link a quotation before Final Save.");
    expect(buttonByLabel("Link quotation").disabled).toBe(true);
  });

  it("never offers a link action in correction mode", async () => {
    await render({ correcting: true });
    expect(document.querySelector('[data-tutorial="po-link-button"]')).toBeNull();

    await render({ sourceState: "never", quoteNumber: "", customerName: "", correcting: true });
    expect(document.querySelector('[data-tutorial="po-link-button"]')).toBeNull();
    expect(document.querySelector('button[aria-label="Link quotation"]')).toBeNull();
  });

  it("truncates a long customer name with its full title", async () => {
    const customerName =
      "PT. Infineon Technologies Batam — Batamindo Industrial Park";
    await render({ customerName });
    const revisionLine = Array.from(card().querySelectorAll("p")).find((node) =>
      node.textContent?.includes("Revision")
    );
    expect(revisionLine?.className).toContain("truncate");
    expect(revisionLine?.getAttribute("title")).toBe(
      `Revision 0 · ${customerName}`
    );
  });
});

describe("PurchaseOrderSourceCard late validity (#057)", () => {
  it("shows the Accepted past validity pill with a note tooltip and accessible label", async () => {
    await render({
      lateValidity: {
        daysPast: 4,
        note: "Customer sent PO late",
        acceptedAt: "2026-04-02T03:00:00Z",
      },
    });
    const source = card();
    expect(source.textContent).toContain("Accepted past validity (+4d)");
    const pill = source.querySelector<HTMLElement>(
      '[aria-label="Accepted past validity (+4d) — Customer sent PO late"]'
    );
    expect(pill).not.toBeNull();
    expect(pill?.getAttribute("title")).toBe(
      "Accepted past validity (+4d) — Customer sent PO late"
    );
  });

  it("hides the pill when no acceptance is present", async () => {
    await render({ lateValidity: null });
    expect(card().textContent).not.toContain("Accepted past validity");
  });
});

describe("PurchaseOrderSourceCard differences (#723)", () => {
  it("groups differences into aligned count rows that expand their own list", async () => {
    const comparison = emptyComparison({
      differences: [
        {
          key: "header:paymentTerms",
          label: "Payment terms",
          poValue: "",
          sourceValue: "30 days",
        },
        {
          key: "line:1:unitPrice",
          label: "Line 1 unit price",
          poValue: "Rp10.000",
          sourceValue: "Rp12.000",
        },
      ],
      missing: [
        {
          QuotationItemNo: 3,
          QuotationSubNo: 1,
          LineLabel: "3.1",
          Description: "pumps",
          UoM: "Unit",
          QuantityScaled: 10000,
          UnitPriceMinor: 5000,
          DiscountEnabled: false,
          DiscountPercent: 0,
        },
      ],
      extraLineNumbers: [5],
    });
    await render({
      lines: [
        { description: "Widget" },
        { description: "Cable" },
        { description: "Bolt" },
        { description: "Nut" },
        { description: "Courier fee" },
      ],
      quoteComparison: comparison,
    });

    const source = card();
    const comparisonSection = source.querySelector<HTMLElement>(
      'section[aria-label="Comparison with the quotation"]'
    );
    expect(comparisonSection).not.toBeNull();
    if (comparisonSection === null) return;
    expect(comparisonSection.textContent).toContain(
      "For reports only — nothing to resolve before Final Save."
    );

    const rows = Array.from(comparisonSection.querySelectorAll("button"));
    expect(rows.map((row) => row.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "Field differences 2",
      "Quotation items not ordered 1",
      "Extra lines 1",
    ]);
    for (const row of rows) {
      expect(row.getAttribute("aria-expanded")).toBe("false");
    }
    expect(comparisonSection.textContent).not.toContain("Payment terms");
    expect(comparisonSection.textContent).not.toContain("pumps");
    expect(comparisonSection.textContent).not.toContain("Courier fee");

    act(() => rows[0].click());
    expect(rows[0].getAttribute("aria-expanded")).toBe("true");
    expect(comparisonSection.textContent).toContain(
      "Payment terms — PO (empty) · Quotation 30 days"
    );
    expect(comparisonSection.textContent).toContain(
      "Line 1 unit price — PO Rp10.000 · Quotation Rp12.000"
    );
    expect(comparisonSection.textContent).not.toContain("pumps");

    act(() => rows[1].click());
    expect(comparisonSection.textContent).toContain("3.1 pumps");
    act(() => rows[2].click());
    expect(comparisonSection.textContent).toContain("Line 5 Courier fee");

    act(() => rows[0].click());
    expect(rows[0].getAttribute("aria-expanded")).toBe("false");
    expect(comparisonSection.textContent).not.toContain("Payment terms");
  });

  it("keeps zero-count rows as plain readouts that only show a disclosure when non-zero", async () => {
    await render({
      quoteComparison: emptyComparison({
        differences: [
          {
            key: "header:incoterms",
            label: "Incoterms",
            poValue: "CIF",
            sourceValue: "EXW",
          },
        ],
      }),
    });

    const comparisonSection = card().querySelector(
      'section[aria-label="Comparison with the quotation"]'
    );
    if (comparisonSection === null) throw new Error("no comparison section");
    const rows = Array.from(comparisonSection.querySelectorAll("button"));
    expect(rows.map((row) => row.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "Field differences 1",
    ]);
    expect(comparisonSection.textContent).toContain("Quotation items not ordered");
    expect(comparisonSection.textContent).toContain("Extra lines");
  });

  it("shows one success line when every compared value matches", async () => {
    await render({ quoteComparison: emptyComparison() });

    const comparisonSection = card().querySelector(
      'section[aria-label="Comparison with the quotation"]'
    );
    if (comparisonSection === null) throw new Error("no comparison section");
    expect(comparisonSection.textContent).toContain("Matches the quotation");
    expect(comparisonSection.textContent).not.toContain("Field differences");
    expect(comparisonSection.textContent).toContain(
      "For reports only — nothing to resolve before Final Save."
    );
    expect(comparisonSection.querySelectorAll("button")).toHaveLength(0);
  });

  it("scrolls an expanded list taller than eight rows inside the card", async () => {
    const differences = Array.from({ length: 10 }, (_, index) => ({
      key: `line:${index + 1}:description`,
      label: `Line ${index + 1} description`,
      poValue: `PO description ${index + 1}`,
      sourceValue: `Quotation description ${index + 1}`,
    }));
    await render({ quoteComparison: emptyComparison({ differences }) });

    const row = document.querySelector<HTMLButtonElement>(
      '[aria-label="Comparison with the quotation"] button'
    );
    if (row === null) throw new Error("no disclosure row");
    act(() => row.click());
    const list = document.querySelector<HTMLElement>(
      '[aria-label="Comparison with the quotation"] ul[id]'
    );
    if (list === null) throw new Error("no expanded list");
    expect(list.querySelectorAll("li")).toHaveLength(10);
    expect(list.className).toContain("max-h-");
    expect(list.className).toContain("overflow-y-auto");
  });

  it("omits the comparison section when there is no comparison", async () => {
    await render({ quoteComparison: null });
    expect(
      document.querySelector('[aria-label="Comparison with the quotation"]')
    ).toBeNull();
  });
});
