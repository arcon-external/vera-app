import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EditorItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";
import { ITEM_EDITOR_QUOTATION_GOLDEN } from "./ItemEditor.quotationGolden";

// The selection / tone / aggregate-tree props are PO-only. The quotation
// editor passes none of them, so its markup must stay byte-identical to the
// golden (one split line and one bulleted line). #735 re-baselined the golden
// deliberately when the quotation moved to the two-tier line grid.
const noop = () => {};

const SPLIT: EditorItem = {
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
      marginEnabled: true,
      marginPercent: "15",
      discountEnabled: false,
      discountPercent: "0",
      bullets: ["Two technicians", "Three days"],
    },
  ],
  showSubPrices: true,
};

const BULLETED: EditorItem = {
  key: 0,
  no: 1,
  description: "Installation service",
  bullets: ["Site survey", "Cable pulling"],
  qty: "3",
  uom: "Pc",
  unitPrice: "250000",
  marginEnabled: true,
  marginPercent: "20",
  discountEnabled: false,
  discountPercent: "0",
  subItems: [],
  showSubPrices: false,
};

export function renderQuotation(): string {
  return renderToString(
    <ItemEditor
      items={[SPLIT, BULLETED]}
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
    />
  );
}

describe("ItemEditor quotation parity", () => {
  it("renders byte-identical quotation markup to the golden, untouched by the PO-only props", () => {
    const html = renderQuotation();
    expect(html).toBe(ITEM_EDITOR_QUOTATION_GOLDEN);
    expect(html).not.toContain("Select line");
    expect(html).not.toContain("data-selected");
    expect(html).not.toContain("data-tone");
    expect(html).not.toContain("data-aggregate-key");
    expect(html).not.toContain("data-item-key");
    expect(html).not.toContain("In aggregate");
  });
});
