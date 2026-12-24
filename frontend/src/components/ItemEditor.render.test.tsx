import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EditorItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";

// Issue #337: the editor's unit-of-measure dropdown is served, not hardcoded.
// These render-to-string pins prove two things the change must hold: the
// dropdown offers exactly the options handed to it (the served list), and
// while that list is empty it shows a disabled pending state instead of a
// stale or invented list. Interaction (choosing a unit) stays hand-driven.

const ITEM: EditorItem = {
  key: 0,
  no: 1,
  description: "Widget",
  bullets: [],
  qty: "1",
  uom: "Pc",
  unitPrice: "1000",
  marginEnabled: false,
  marginPercent: "0",
  discountEnabled: false,
  discountPercent: "0",
  subItems: [],
  showSubPrices: false,
};

const noop = () => {};

function render(overrides: Partial<Parameters<typeof ItemEditor>[0]> = {}): string {
  return renderToString(
    <ItemEditor
      items={[ITEM]}
      uomOptions={[
        { value: "Lot", label: "Lot" },
        { value: "Pc", label: "Pc" },
        { value: "m2", label: "m²" },
      ]}
      onAddItem={noop}
      onRemoveItem={noop}
      onChange={noop}
      onAddBullet={noop}
      onRemoveBullet={noop}
      onBulletChange={noop}
      onEnableSubItems={noop}
      onDisableSubItems={noop}
      onAddSubRow={noop}
      onRemoveSubRow={noop}
      onPatchSubRow={noop}
      onMoveSubRow={noop}
      onPasteSubRows={noop}
      onAddSubBullet={noop}
      onRemoveSubBullet={noop}
      onSubBulletChange={noop}
      onPasteItems={noop}
      {...overrides}
    />
  );
}

/** The UoM <select> for line 1, by its aria-label. */
function uomSelect(html: string): string {
  const start = html.indexOf('aria-label="Unit of measure for line 1"');
  expect(start, `expected the line UoM select in: ${html}`).toBeGreaterThan(0);
  const selectStart = html.lastIndexOf("<select", start);
  const selectEnd = html.indexOf("</select>", start);
  return html.slice(selectStart, selectEnd);
}

/** Returns the decoded background-image data URI out of a markup segment's
 *  inline style: React SSR escapes both the attribute's double quotes and the
 *  URI's single quotes as entities, so they are undone before decoding. The
 *  same helper as the Company panels' chevron pins (#429). */
function decodedChevron(segment: string): string {
  const match = segment.match(/background-image:url\((.*?)\)/);
  expect(match, `expected a background-image url in: ${segment}`).toBeDefined();
  const escaped = (match as RegExpMatchArray)[1].replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
  return decodeURIComponent(escaped);
}

describe("ItemEditor served UoM dropdown", () => {
  it("offers exactly the options it is handed, and selects the stored unit", () => {
    const select = uomSelect(render());
    expect(select).toContain('value="Lot"');
    expect(select).toContain('value="Pc"');
    expect(select).toContain('value="m2"');
    expect(select).toContain("m²"); // the label, not the value, prints
    const pc = select.split("<option").slice(1).find((segment) => segment.includes('value="Pc"'));
    expect(pc).toContain("selected");
    expect(select).not.toContain('disabled=""');
  });

  it("renders a stored unit that is off the served list as (not recognised)", () => {
    const select = uomSelect(render({ items: [{ ...ITEM, uom: "Meter" }] }));
    expect(select).toContain("Meter (not recognised)");
  });

  it("shows a disabled pending state, not a stale or invented list, while the served list is empty", () => {
    const select = uomSelect(render({ uomOptions: [] }));
    expect(select).toContain('disabled=""');
    expect(select).toContain("Loading units…");
    // No real unit can be offered from an empty list.
    expect(select).not.toContain('value="Lot"');
    expect(select).not.toContain("not recognised");
  });

  it("honours an explicit pending label (the failure case names it)", () => {
    const select = uomSelect(render({ uomOptions: [], uomPendingLabel: "Units unavailable" }));
    expect(select).toContain("Units unavailable");
    expect(select).toContain('disabled=""');
  });
});

// Issue #430: the chevron is a data-URI SVG drawn as a CSS background. Parsed
// in image mode nothing implies the SVG namespace, so without an explicit
// xmlns the browser paints nothing at all — silently, with no console error —
// and every select using this idiom loses its arrow. The pin decodes the URI
// (the same bytes the browser parses, so an escaped or misplaced attribute
// cannot pass) and asserts the xmlns is present and nothing else moved: only
// the attribute was added to the broken copy.
describe("ItemEditor UoM chevron (#430)", () => {
  const ITEM_WITH_SUBITEM: EditorItem = {
    ...ITEM,
    key: 1,
    description: "Installation",
    subItems: [
      {
        id: 1,
        no: 1,
        description: "Cable tray",
        qty: "10",
        uom: "m",
        unitCost: "5000",
        marginEnabled: false,
        marginPercent: "0",
        discountEnabled: false,
        discountPercent: "0",
        bullets: [],
      },
    ],
  };

  it("draws the chevron from an image-mode SVG carrying its xmlns, on every select that uses it", () => {
    // One plain line, plus one line whose panel is open with a sub-item, so
    // both UoMSelect call sites — the line row and the sub-item row — are on
    // the page and both are pinned by the same assertions.
    const html = render({ items: [ITEM, ITEM_WITH_SUBITEM] });
    const selects = html.split("<select").slice(1).map((segment) => segment.split("</select>")[0]);
    expect(selects.length).toBe(2);
    for (const select of selects) {
      expect(select).toContain("background-image");
      expect(select).toContain("data:image/svg+xml");
      // The decoded URI must carry an svg element that names its namespace:
      // this is the assertion the broken copy fails.
      expect(decodedChevron(select)).toContain("<svg xmlns='http://www.w3.org/2000/svg'");
      // …and byte-for-byte the intended SVG, so nothing else may move with
      // it: the path, size, position and encoding are pinned by the same
      // assertion. The only difference from the broken copy is the xmlns.
      expect(decodedChevron(select)).toContain(
        "<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' " +
          "fill='none' stroke='#767469' stroke-width='2' stroke-linecap='round'>" +
          "<path d='m6 9 6 6 6-6'/></svg>"
      );
    }
  });
});

// Issue #573: the PO reuses this component in purchase-order mode. Margin is a
// quotation concept and is absent; sub-items and their sub-sub lines stay,
// because a PO line can be a priced package exactly as a quotation line can.
describe("ItemEditor purchase-order mode (#573)", () => {
  const USD = {
    code: "USD",
    exponent: 2,
    symbol: "$",
    position: "before" as const,
    groupSep: ",",
    decimalSep: ".",
    symbolSpaced: false,
  };

  const split: EditorItem = {
    key: 1,
    no: 2,
    description: "LV distribution panel",
    bullets: [],
    qty: "1",
    uom: "Lot",
    unitPrice: "",
    marginEnabled: false,
    marginPercent: "0",
    discountEnabled: false,
    discountPercent: "0",
    showSubPrices: true,
    subItems: [
      {
        id: 11,
        no: 1,
        description: "Panel",
        qty: "1",
        uom: "Pc",
        unitCost: "1850000",
        marginEnabled: false,
        marginPercent: "0",
        discountEnabled: true,
        discountPercent: "5",
        bullets: ["IP54 enclosure"],
      },
      {
        id: 12,
        no: 2,
        description: "Wiring",
        qty: "2",
        uom: "Lot",
        unitCost: "675000",
        marginEnabled: false,
        marginPercent: "0",
        discountEnabled: false,
        discountPercent: "0",
        bullets: ["Two technicians", "Three days"],
      },
    ],
  };

  it("hides margin and discount but keeps sub-items and sub-sub lines", () => {
    const html = render({ items: [split], mode: "purchase-order", currency: USD });
    expect(html).not.toContain(">Margin<");
    // #722: the banner is replaced by the aligned tree and the row menu.
    expect(html).not.toContain("Sub-items: priced individually; the line totals their sum");
    expect(html).toContain("Add sub-item");
    expect(html).toContain('aria-label="More actions for sub-item 1 of line 1"');
    expect(html).toContain("IP54 enclosure");
    expect(html).toContain("Two technicians");
    // #653: the PO has no discount column or input at either depth, and the
    // negotiated price is labelled as a price rather than a supplier cost.
    expect(html).not.toContain(">Discount<");
    expect(html).not.toContain(">Unit cost<");
    expect(html).toContain(">Unit price<");
    expect(html).not.toContain("Enable a discount for sub-item 1 of line 1");
    expect(html).not.toContain("Discount percentage for sub-item 1 of line 1");
    expect(html).not.toContain('aria-label="Enable a discount for line 1"');
    // #648 spec review: the split line's own discount control is absent too,
    // not only the sub-item's.
    expect(html).not.toContain('aria-label="Discount percentage for line 1"');
  });

  it("hides the Discount column and labels the price for a plain PO row", () => {
    const html = render({
      items: [{ ...ITEM, unitPrice: "1000" }],
      mode: "purchase-order",
      currency: USD,
    });
    expect(html).not.toContain(">Discount<");
    expect(html).not.toContain(">Unit cost<");
    expect(html).toContain(">Unit price<");
    expect(html).not.toContain('aria-label="Enable a discount for line 1"');
    // #648 spec review: the percentage input is gone in PO mode as well.
    expect(html).not.toContain('aria-label="Discount percentage for line 1"');
  });

  it("shows Unsold, extra-income and price-variance badges in PO mode", () => {
    const item: EditorItem = {
      ...ITEM,
      qty: "3",
      unitPrice: "9000",
      quotedUnitPriceMinor: 10000,
      remainingQuantityScaled: 50000,
      discountEnabled: false,
      discountPercent: "0",
    };
    const html = render({ items: [item], mode: "purchase-order", currency: USD });
    expect(html).toContain('data-variance-badge="unsold"');
    expect(html).toContain("2 remaining (Unsold)");
    expect(html).toContain('data-variance-badge="priceLoss"');
    expect(html).toContain("vs quoted (Price loss)");
    expect(html).not.toContain('aria-label="Enable a discount for line 1"');

    const over: EditorItem = {
      ...item,
      qty: "7",
      unitPrice: "11000",
    };
    const extra = render({ items: [over], mode: "purchase-order", currency: USD });
    expect(extra).toContain('data-variance-badge="quantityExtra"');
    expect(extra).toContain("+2 over quoted (Extra income)");
    expect(extra).toContain('data-variance-badge="priceExtra"');
    expect(extra).toContain("vs quoted (Price extra income)");
  });

  it("keeps margin, Unit cost and Discount in quotation mode", () => {
    const html = render({ items: [{ ...ITEM, unitPrice: "1000" }] });
    expect(html).toContain(">Margin<");
    expect(html).toContain("Enable profit margin for line 1");
    expect(html).toContain(">Unit cost<");
    expect(html).toContain(">Discount<");
  });

  it("multiplies a decimal PO quantity exactly", () => {
    const html = render({
      items: [{ ...ITEM, qty: "2.5", unitPrice: "1000" }],
      mode: "purchase-order",
      currency: USD,
    });
    // 2.5 × $10.00 = $25.00, not the truncated 2 × $10.00.
    expect(html).toContain("$25.00");
    expect(html).not.toContain("$20.00");
  });
});

// Issue #648: the editor must show what a purchase order already bought
// against the revision it is editing. The badge is keyed by the line's stable
// number, and a new line carries number 0 -- it must never inherit a bought
// count. A failed availability read passes no map, which paints nothing: a
// fabricated "Bought 0" would read as a confirmed empty purchase history.
describe("ItemEditor bought counts (#648)", () => {
  const bought = new Map<string, number>([
    ["1:0", 20000],
    ["2:1", 25000],
  ]);

  const split: EditorItem = {
    key: 1,
    no: 2,
    description: "Installation",
    bullets: [],
    qty: "1",
    uom: "Lot",
    unitPrice: "0",
    marginEnabled: false,
    marginPercent: "0",
    discountEnabled: false,
    discountPercent: "0",
    showSubPrices: false,
    subItems: [
      {
        id: 1,
        no: 1,
        description: "Labour",
        qty: "1",
        uom: "Lot",
        unitCost: "4000000",
        marginEnabled: false,
        marginPercent: "0",
        discountEnabled: false,
        discountPercent: "0",
        bullets: [],
      },
    ],
  };

  it("shows Bought N on a bought line and on its bought sub-item", () => {
    const html = render({ items: [ITEM, split], boughtQuantities: bought });
    expect(html.match(/data-bought-badge/g) ?? []).toHaveLength(2);
    expect(html).toContain("Bought 2");
    expect(html).toContain("Bought 2.5");
  });

  // #735: the quotation's Remove line moved into the row's ⋯ menu, which
  // renders its items only when open, so the bought warning on it is pinned
  // through the DOM in ItemEditor.quotationGrid.dom.test.tsx ("warns on the
  // remove item before a bought line is removed").

  it("shows no badge for a new line, an unbought line or a missing answer", () => {
    const newLine = render({ items: [{ ...ITEM, no: 0 }], boughtQuantities: bought });
    expect(newLine).not.toContain("data-bought-badge");

    const unbought = render({ items: [{ ...ITEM, no: 9 }], boughtQuantities: bought });
    expect(unbought).not.toContain("data-bought-badge");

    const unavailable = render({ items: [ITEM] });
    expect(unavailable).not.toContain("data-bought-badge");
  });
});
