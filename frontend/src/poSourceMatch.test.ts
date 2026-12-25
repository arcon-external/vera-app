import { describe, expect, it } from "vitest";
import type { CurrencyInfo } from "./format";
import type { PurchaseOrderSourceLineDTO } from "./poFinalize";
import type { POSourceAvailability } from "./poSelector";
import type { PurchaseOrderLine } from "./purchaseOrder";
import {
  applyMatches,
  claimedRefs,
  clearMatch,
  ghostGroups,
  isLegacyLine,
  leafRef,
  lineFromLeaf,
  lineRef,
  matchLines,
  matchPickerOptions,
  sourceLeaves,
  unknownRefs,
  type SourceLeaf,
} from "./poSourceMatch";

const IDR: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

function dto(
  overrides: Partial<PurchaseOrderSourceLineDTO> = {}
): PurchaseOrderSourceLineDTO {
  return {
    QuotationItemNo: 1,
    QuotationSubNo: null,
    LineLabel: "1",
    Description: "Widget",
    UoM: "Pc",
    QuantityScaled: 20_000,
    UnitPriceMinor: 10_000,
    QuotedUnitPriceMinor: 10_000,
    DiscountEnabled: false,
    DiscountPercent: 0,
    ...overrides,
  };
}

function availability(
  items: Array<{
    itemNo: number;
    subNo: number | null;
    remaining: number;
    quoted?: number;
  }>
): POSourceAvailability {
  return {
    quotationId: 1,
    revisionNumber: 1,
    latestRevision: 1,
    allBought: false,
    legacyHeaderDiscount: false,
    savedPoCount: 1,
    draftPoCount: 0,
    closed: false,
    closedAt: null,
    closedReason: "",
    validUntil: null,
    expiredUnclosed: false,
    items: items.map((entry) => ({
      quotationItemNo: entry.itemNo,
      quotationSubNo: entry.subNo,
      label: leafRef(entry.itemNo, entry.subNo),
      description: "D",
      uom: "Pc",
      quotedQuantityScaled: 20_000,
      boughtQuantityScaled: 0,
      draftQuantityScaled: 0,
      remainingQuantityScaled: entry.remaining,
      overBoughtQuantityScaled: 0,
      quotedUnitPriceMinor: entry.quoted ?? 10_000,
    })),
  };
}

function poLine(overrides: Partial<PurchaseOrderLine> = {}): PurchaseOrderLine {
  return {
    key: 1,
    clientKey: "client:1",
    description: "Widget",
    quantity: "2",
    uom: "Pc",
    unitPrice: "Rp10.000",
    discountEnabled: false,
    discountPercent: "0",
    quotationItemNo: null,
    quotationSubNo: null,
    lineKind: "extra",
    groupKey: "",
    parentDescription: "",
    descriptionLines: [],
    aggregateKey: null,
    ...overrides,
  };
}

function leaf(overrides: Partial<SourceLeaf> = {}): SourceLeaf {
  const itemNo = overrides.itemNo ?? 1;
  const subNo = overrides.subNo === undefined ? null : overrides.subNo;
  const ref = leafRef(itemNo, subNo);
  return {
    ref,
    itemNo,
    subNo,
    label: ref,
    description: "Widget",
    parentDescription: subNo === null ? "" : "Package",
    groupKey: subNo === null ? "" : `q:${itemNo}`,
    uom: "Pc",
    quotedQuantityScaled: 20_000,
    quotedUnitPriceMinor: 10_000,
    remainingQuantityScaled: null,
    descriptionLines: [],
    ...overrides,
  };
}

describe("leafRef and lineRef", () => {
  it("formats plain and sub-item refs", () => {
    expect(leafRef(3, null)).toBe("3");
    expect(leafRef(3, undefined)).toBe("3");
    expect(leafRef(3, 1)).toBe("3.1");
  });

  it("reads a line reference, or null when unlinked", () => {
    expect(lineRef(poLine({ quotationItemNo: 3, quotationSubNo: null }))).toBe("3");
    expect(lineRef(poLine({ quotationItemNo: 3, quotationSubNo: 2 }))).toBe("3.2");
    expect(lineRef(poLine({ quotationItemNo: null, quotationSubNo: null }))).toBeNull();
  });
});

describe("sourceLeaves", () => {
  it("maps plain and sub-item DTO lines to leaves", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1, Description: "Widget", DescriptionLines: ["Note"] }),
      dto({
        QuotationItemNo: 2,
        QuotationSubNo: 1,
        LineLabel: "2.1",
        Description: "Mounting",
        ParentDescription: "Mounting package",
        UoM: "Set",
        QuantityScaled: 10_000,
        UnitPriceMinor: 42_000,
        QuotedUnitPriceMinor: 42_000,
        DescriptionLines: ["Cable tray"],
      }),
    ]);
    expect(leaves).toHaveLength(2);
    expect(leaves[0]).toMatchObject({
      ref: "1",
      label: "1",
      itemNo: 1,
      subNo: null,
      description: "Widget",
      parentDescription: "",
      groupKey: "",
      quotedQuantityScaled: 20_000,
      quotedUnitPriceMinor: 10_000,
      remainingQuantityScaled: null,
      descriptionLines: ["Note"],
    });
    expect(leaves[1]).toMatchObject({
      ref: "2.1",
      label: "2.1",
      itemNo: 2,
      subNo: 1,
      description: "Mounting",
      parentDescription: "Mounting package",
      groupKey: "q:2",
      uom: "Set",
      quotedQuantityScaled: 10_000,
      quotedUnitPriceMinor: 42_000,
      remainingQuantityScaled: null,
      descriptionLines: ["Cable tray"],
    });
  });

  it("prefers the availability read for the baseline and remaining quantity", () => {
    const leaves = sourceLeaves(
      [dto({ QuotationItemNo: 1, QuotedUnitPriceMinor: 9_000 })],
      availability([{ itemNo: 1, subNo: null, remaining: 5_000, quoted: 11_000 }])
    );
    expect(leaves[0].quotedUnitPriceMinor).toBe(11_000);
    expect(leaves[0].remainingQuantityScaled).toBe(5_000);
  });

  it("keeps remaining null when no availability read exists", () => {
    const leaves = sourceLeaves([dto()], null);
    expect(leaves[0].remainingQuantityScaled).toBeNull();
  });

  it("falls back to the DTO baseline when availability is absent", () => {
    const leaves = sourceLeaves([
      dto({ UnitPriceMinor: 8_000, QuotedUnitPriceMinor: 7_000 }),
    ]);
    expect(leaves[0].quotedUnitPriceMinor).toBe(7_000);
    const noBaseline = sourceLeaves([
      dto({ UnitPriceMinor: 8_000, QuotedUnitPriceMinor: undefined }),
    ]);
    expect(noBaseline[0].quotedUnitPriceMinor).toBe(8_000);
  });
});

describe("isLegacyLine", () => {
  it("is a persisted quotation row with both refs null", () => {
    expect(
      isLegacyLine(poLine({ persistedId: 4, lineKind: "quotation" }))
    ).toBe(true);
  });

  it("is not a fresh row, an extra row, or a row with a reference", () => {
    expect(isLegacyLine(poLine({ lineKind: "quotation" }))).toBe(false);
    expect(
      isLegacyLine(poLine({ persistedId: 4, lineKind: "extra" }))
    ).toBe(false);
    expect(
      isLegacyLine(
        poLine({
          persistedId: 4,
          lineKind: "quotation",
          quotationItemNo: 1,
        })
      )
    ).toBe(false);
  });
});

describe("claimedRefs", () => {
  it("collects claimed refs and reports duplicates with line keys", () => {
    const lines = [
      poLine({ key: 1, clientKey: "client:a", quotationItemNo: 3, quotationSubNo: 1 }),
      poLine({ key: 2, clientKey: "client:b", quotationItemNo: 3, quotationSubNo: 1 }),
      poLine({ key: 3, clientKey: "client:c", quotationItemNo: 4, quotationSubNo: null }),
      poLine({ key: 4, clientKey: "client:d" }),
    ];
    const { claimed, duplicates } = claimedRefs(lines);
    expect(Array.from(claimed).sort()).toEqual(["3.1", "4"]);
    expect(duplicates.get("3.1")).toEqual([1, 2]);
    expect(duplicates.has("4")).toBe(false);
  });
});

describe("unknownRefs", () => {
  it("maps a line key to a ref that is not a leaf of this revision", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1 }),
      dto({ QuotationItemNo: 2, QuotationSubNo: 1, LineLabel: "2.1" }),
    ]);
    const lines = [
      poLine({ key: 1, quotationItemNo: 1, quotationSubNo: null }),
      poLine({ key: 2, quotationItemNo: 2, quotationSubNo: 2 }),
      poLine({ key: 3 }),
      poLine({ key: 4, quotationItemNo: 9, quotationSubNo: null }),
    ];
    const unknown = unknownRefs(lines, leaves);
    expect(Array.from(unknown.entries())).toEqual([
      [2, "2.2"],
      [4, "9"],
    ]);
  });
});

describe("ghostGroups", () => {
  it("offers every unclaimed leaf in quotation order when availability is unknown", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1, Description: "Widget" }),
      dto({ QuotationItemNo: 2, Description: "Another" }),
    ]);
    const groups = ghostGroups(leaves, []);
    expect(groups.map((group) => group.key)).toEqual([
      "ghost-group:1",
      "ghost-group:2",
    ]);
    expect(groups[0]).toMatchObject({
      itemNo: 1,
      title: "Widget",
      split: false,
    });
    expect(groups[0].leaves.map((entry) => entry.ref)).toEqual(["1"]);
  });

  it("groups split-item leaves under one group titled by the parent", () => {
    const leaves = sourceLeaves([
      dto({
        QuotationItemNo: 2,
        QuotationSubNo: 1,
        LineLabel: "2.1",
        ParentDescription: "Mounting package",
        Description: "A",
      }),
      dto({
        QuotationItemNo: 2,
        QuotationSubNo: 2,
        LineLabel: "2.2",
        ParentDescription: "Mounting package",
        Description: "B",
      }),
    ]);
    const groups = ghostGroups(leaves, []);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      key: "ghost-group:2",
      itemNo: 2,
      title: "Mounting package",
      split: true,
    });
    expect(groups[0].leaves.map((entry) => entry.ref)).toEqual(["2.1", "2.2"]);
  });

  it("hides a claimed leaf and keeps the unclaimed sibling", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 2, QuotationSubNo: 1, LineLabel: "2.1", ParentDescription: "Package", Description: "A" }),
      dto({ QuotationItemNo: 2, QuotationSubNo: 2, LineLabel: "2.2", ParentDescription: "Package", Description: "B" }),
    ]);
    const lines = [
      poLine({ key: 1, quotationItemNo: 2, quotationSubNo: 1, lineKind: "quotation" }),
    ];
    const groups = ghostGroups(leaves, lines);
    expect(groups).toHaveLength(1);
    expect(groups[0].split).toBe(true);
    expect(groups[0].leaves.map((entry) => entry.ref)).toEqual(["2.2"]);
  });

  it("drops the group entirely once every leaf is claimed", () => {
    const leaves = sourceLeaves([dto({ QuotationItemNo: 1 })]);
    const lines = [
      poLine({ key: 1, quotationItemNo: 1, quotationSubNo: null, lineKind: "quotation" }),
    ];
    expect(ghostGroups(leaves, lines)).toEqual([]);
  });

  it("never offers a zero-remaining leaf and offers null availability", () => {
    const leaves = sourceLeaves(
      [
        dto({ QuotationItemNo: 1, Description: "Bought out" }),
        dto({ QuotationItemNo: 2, Description: "Unknown" }),
      ],
      availability([
        { itemNo: 1, subNo: null, remaining: 0 },
        { itemNo: 2, subNo: null, remaining: 10_000 },
      ])
    );
    // Null availability is exercised by the second leaf's sibling below.
    const noRead = sourceLeaves([
      dto({ QuotationItemNo: 3, Description: "No read" }),
    ]);
    expect(ghostGroups(leaves, []).map((group) => group.itemNo)).toEqual([2]);
    expect(ghostGroups(noRead, []).map((group) => group.itemNo)).toEqual([3]);
  });

  it("respects hidden refs", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1, Description: "One" }),
      dto({ QuotationItemNo: 2, Description: "Two" }),
    ]);
    const groups = ghostGroups(leaves, [], new Set(["1"]));
    expect(groups.map((group) => group.itemNo)).toEqual([2]);
  });

  it("disappears a ghost when a line claims the ref even with a different price and quantity", () => {
    const leaves = sourceLeaves([dto({ QuotationItemNo: 3, Description: "Widget" })]);
    const lines = [
      poLine({
        key: 1,
        quotationItemNo: 3,
        quotationSubNo: null,
        lineKind: "quotation",
        quantity: "9",
        unitPrice: "Rp99.999",
      }),
    ];
    expect(ghostGroups(leaves, lines)).toEqual([]);
  });
});

describe("matchLines", () => {
  it("assigns an exact description and UoM match", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 3, Description: "Cable tray", UoM: "M" }),
    ]);
    const lines = [poLine({ clientKey: "client:a", description: "Cable tray", uom: "M" })];
    const result = matchLines(lines, leaves);
    expect(result.assignments.get("client:a")).toBe("3");
    expect(result.assignments.size).toBe(1);
    expect(result.suggestions.size).toBe(0);
    expect(result.ambiguous.size).toBe(0);
    expect(result.unmatched).toEqual([]);
  });

  it("suggests a description-only match when UoM differs", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 3, Description: "Cable tray", UoM: "M" }),
    ]);
    const lines = [poLine({ clientKey: "client:a", description: "Cable tray", uom: "Pc" })];
    const result = matchLines(lines, leaves);
    expect(result.assignments.size).toBe(0);
    const suggestion = result.suggestions.get("client:a");
    expect(suggestion?.ref).toBe("3");
    expect(suggestion?.reason).toBe("description");
  });

  it("suggests the best similar leaf at or above 0.75 Dice similarity", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1, Description: "Cable termination and labelling", UoM: "Pc" }),
      dto({ QuotationItemNo: 2, Description: "Cable tray installation", UoM: "Pc" }),
    ]);
    const lines = [
      poLine({ clientKey: "client:a", description: "Cable termination and labelling", uom: "Lots" }),
    ];
    // Exact description with different UoM -> description suggestion wins.
    const exact = matchLines(lines, leaves);
    expect(exact.suggestions.get("client:a")?.reason).toBe("description");

    const similarLines = [
      poLine({ clientKey: "client:b", description: "Cable termination and labelled", uom: "Pc" }),
    ];
    const similar = matchLines(similarLines, leaves);
    const suggestion = similar.suggestions.get("client:b");
    expect(suggestion?.reason).toBe("similar");
    expect(suggestion?.ref).toBe("1");
    expect(suggestion?.score).toBeGreaterThanOrEqual(0.75);
  });

  it("reports ambiguity when one line matches two leaves exactly", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1, Description: "Widget", UoM: "Pc" }),
      dto({ QuotationItemNo: 2, Description: "Widget", UoM: "Pc" }),
    ]);
    const lines = [poLine({ clientKey: "client:a", description: "Widget", uom: "Pc" })];
    const result = matchLines(lines, leaves);
    expect(result.assignments.size).toBe(0);
    expect(result.suggestions.size).toBe(0);
    expect(result.ambiguous.get("client:a")?.map((c) => c.ref).sort()).toEqual(["1", "2"]);
    expect(result.unmatched).toEqual([]);
  });

  it("reports ambiguity when one leaf exact-matches two lines", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1, Description: "Widget", UoM: "Pc" }),
    ]);
    const lines = [
      poLine({ key: 1, clientKey: "client:a", description: "Widget", uom: "Pc" }),
      poLine({ key: 2, clientKey: "client:b", description: "widget", uom: "pc" }),
    ];
    const result = matchLines(lines, leaves);
    expect(result.assignments.size).toBe(0);
    expect(result.ambiguous.get("client:a")?.map((c) => c.ref)).toEqual(["1"]);
    expect(result.ambiguous.get("client:b")?.map((c) => c.ref)).toEqual(["1"]);
  });

  it("never matches empty or whitespace descriptions", () => {
    const leaves = sourceLeaves([dto({ QuotationItemNo: 1, Description: "Widget" })]);
    const lines = [
      poLine({ clientKey: "client:a", description: "" }),
      poLine({ clientKey: "client:b", description: "   \t " }),
    ];
    const result = matchLines(lines, leaves);
    expect(result.assignments.size).toBe(0);
    expect(result.suggestions.size).toBe(0);
    expect(result.ambiguous.size).toBe(0);
  });

  it("normalizes case, whitespace, trailing punctuation and NFKC", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1, Description: "  Ｃａｂｌｅ   Tray. ", UoM: " Ｍ " }),
    ]);
    const lines = [
      poLine({ clientKey: "client:a", description: "cable tray", uom: "m" }),
    ];
    const result = matchLines(lines, leaves);
    expect(result.assignments.get("client:a")).toBe("1");

    const punctuation = matchLines(
      [poLine({ clientKey: "client:b", description: "Cable tray,", uom: "m;" })],
      leaves
    );
    expect(punctuation.assignments.get("client:b")).toBe("1");
  });

  it("never offers a claimed leaf", () => {
    const leaves = sourceLeaves([dto({ QuotationItemNo: 1, Description: "Widget" })]);
    const lines = [
      poLine({ key: 1, clientKey: "client:claimed", quotationItemNo: 1, quotationSubNo: null, lineKind: "quotation" }),
      poLine({ key: 2, clientKey: "client:free", description: "Widget", uom: "Pc" }),
    ];
    const result = matchLines(lines, leaves);
    expect(result.assignments.size).toBe(0);
    expect(result.suggestions.size).toBe(0);
    expect(result.ambiguous.size).toBe(0);
    expect(result.unmatched).toEqual(["client:free"]);
  });

  it("excludes loaded legacy lines", () => {
    const leaves = sourceLeaves([dto({ QuotationItemNo: 1, Description: "Widget" })]);
    const lines = [
      poLine({
        clientKey: "client:legacy",
        persistedId: 9,
        lineKind: "quotation",
        description: "Widget",
        uom: "Pc",
      }),
    ];
    const result = matchLines(lines, leaves);
    expect(result.assignments.size).toBe(0);
    expect(result.suggestions.size).toBe(0);
    expect(result.unmatched).toEqual([]);
  });

  it("keeps manual lines sticky", () => {
    const leaves = sourceLeaves([dto({ QuotationItemNo: 1, Description: "Widget" })]);
    const lines = [
      poLine({ clientKey: "client:a", description: "Widget", uom: "Pc", matchOrigin: "manual" }),
    ];
    const result = matchLines(lines, leaves);
    expect(result.assignments.size).toBe(0);
    expect(result.suggestions.size).toBe(0);
    expect(result.unmatched).toEqual([]);
  });

  it("restricts eligibility to onlyClientKeys", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1, Description: "One" }),
      dto({ QuotationItemNo: 2, Description: "Two" }),
    ]);
    const lines = [
      poLine({ key: 1, clientKey: "client:a", description: "One", uom: "Pc" }),
      poLine({ key: 2, clientKey: "client:b", description: "Two", uom: "Pc" }),
    ];
    const result = matchLines(lines, leaves, { onlyClientKeys: new Set(["client:b"]) });
    expect(Array.from(result.assignments.entries())).toEqual([["client:b", "2"]]);
  });

  it("reports unmatched lines that found no candidate", () => {
    const leaves = sourceLeaves([dto({ QuotationItemNo: 1, Description: "Cable tray" })]);
    const lines = [
      poLine({ clientKey: "client:a", description: "Unrelated thing", uom: "Pc" }),
    ];
    const result = matchLines(lines, leaves);
    expect(result.unmatched).toEqual(["client:a"]);
  });

  it("assigns regardless of the line's price and quantity", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1, Description: "Widget", UoM: "Pc" }),
    ]);
    const lines = [
      poLine({
        clientKey: "client:a",
        description: "Widget",
        uom: "Pc",
        quantity: "999",
        unitPrice: "Rp1",
      }),
    ];
    expect(matchLines(lines, leaves).assignments.get("client:a")).toBe("1");
  });
});

describe("applyMatches", () => {
  it("applies the reference and quotation metadata while keeping typed values", () => {
    const leaves = sourceLeaves(
      [
        dto({
          QuotationItemNo: 2,
          QuotationSubNo: 1,
          LineLabel: "2.1",
          Description: "Quoted description",
          ParentDescription: "Package",
          UoM: "Set",
          QuotedUnitPriceMinor: 42_000,
          QuantityScaled: 5_000,
          DescriptionLines: ["Leaf bullet"],
        }),
      ],
      availability([{ itemNo: 2, subNo: 1, remaining: 3_000, quoted: 42_000 }])
    );
    const line = poLine({
      key: 7,
      clientKey: "client:a",
      description: "Typed description",
      quantity: "4",
      unitPrice: "Rp40.000",
      uom: "Lot",
      descriptionLines: ["Typed bullet"],
      lineKind: "extra",
    });
    const [applied] = applyMatches(
      [line],
      leaves,
      new Map([["client:a", "2.1"]]),
      "auto"
    );
    expect(applied).toMatchObject({
      key: 7,
      clientKey: "client:a",
      description: "Typed description",
      quantity: "4",
      unitPrice: "Rp40.000",
      uom: "Lot",
      lineKind: "quotation",
      quotationItemNo: 2,
      quotationSubNo: 1,
      groupKey: "q:2",
      parentDescription: "Package",
      quotedUnitPriceMinor: 42_000,
      remainingQuantityScaled: 3_000,
      matchOrigin: "auto",
      descriptionLines: ["Typed bullet"],
    });
  });

  it("falls back to the leaf's description bullets when the line has none", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1, DescriptionLines: ["Leaf bullet"] }),
    ]);
    const [applied] = applyMatches(
      [poLine({ clientKey: "client:a", descriptionLines: [] })],
      leaves,
      new Map([["client:a", "1"]]),
      "manual"
    );
    expect(applied.descriptionLines).toEqual(["Leaf bullet"]);
    expect(applied.matchOrigin).toBe("manual");
  });

  it("leaves unknown refs and unknown client keys untouched", () => {
    const leaves = sourceLeaves([dto({ QuotationItemNo: 1 })]);
    const lines = [
      poLine({ key: 1, clientKey: "client:a" }),
      poLine({ key: 2, clientKey: "client:b" }),
    ];
    const applied = applyMatches(
      lines,
      leaves,
      new Map([
        ["client:a", "9"],
        ["client:missing", "1"],
      ]),
      "auto"
    );
    expect(applied[0]).toEqual(lines[0]);
    expect(applied[1]).toEqual(lines[1]);
  });
});

describe("clearMatch", () => {
  it("turns a quotation line back into an explicit extra with typed values intact", () => {
    const line = poLine({
      key: 3,
      clientKey: "client:a",
      description: "Typed",
      quantity: "4",
      unitPrice: "Rp40.000",
      uom: "Lot",
      descriptionLines: ["Typed bullet"],
      lineKind: "quotation",
      quotationItemNo: 2,
      quotationSubNo: 1,
      groupKey: "q:2",
      parentDescription: "Package",
      quotedUnitPriceMinor: 42_000,
      remainingQuantityScaled: 3_000,
      matchOrigin: "auto",
      aggregateKey: 5,
    });
    const cleared = clearMatch(line);
    expect(cleared).toMatchObject({
      key: 3,
      clientKey: "client:a",
      description: "Typed",
      quantity: "4",
      unitPrice: "Rp40.000",
      uom: "Lot",
      descriptionLines: ["Typed bullet"],
      lineKind: "extra",
      quotationItemNo: null,
      quotationSubNo: null,
      groupKey: "",
      parentDescription: "",
      quotedUnitPriceMinor: null,
      remainingQuantityScaled: null,
      matchOrigin: "manual",
      aggregateKey: 5,
    });
  });
});

describe("matchPickerOptions", () => {
  it("lists every leaf with the line claiming it, ignoring the current line", () => {
    const leaves = sourceLeaves([
      dto({ QuotationItemNo: 1, Description: "One" }),
      dto({ QuotationItemNo: 2, QuotationSubNo: 1, LineLabel: "2.1", Description: "Two" }),
      dto({ QuotationItemNo: 3, Description: "Three" }),
    ]);
    const lines = [
      poLine({ key: 10, quotationItemNo: 1, quotationSubNo: null, lineKind: "quotation" }),
      poLine({ key: 11, quotationItemNo: 2, quotationSubNo: 1, lineKind: "quotation" }),
      poLine({ key: 12 }),
      poLine({ key: 13, quotationItemNo: 1, quotationSubNo: null, lineKind: "quotation" }),
    ];
    const forThird = matchPickerOptions(leaves, lines, 12);
    expect(forThird).toEqual([
      { ref: "1", label: "1", description: "One", claimedByLine: 1 },
      { ref: "2.1", label: "2.1", description: "Two", claimedByLine: 2 },
      { ref: "3", label: "3", description: "Three", claimedByLine: null },
    ]);
    const forFirst = matchPickerOptions(leaves, lines, 10);
    expect(forFirst[0].claimedByLine).toBe(4);
  });
});

describe("lineFromLeaf", () => {
  it("materializes a plain leaf with remaining quantity and quoted baseline", () => {
    const leafValue = leaf({
      ref: "3",
      itemNo: 3,
      subNo: null,
      description: "Plain widget",
      uom: "Pc",
      quotedQuantityScaled: 20_000,
      quotedUnitPriceMinor: 10_000,
      remainingQuantityScaled: 5_000,
      descriptionLines: ["Note"],
    });
    const line = lineFromLeaf(leafValue, IDR, 12, 4);
    expect(line).toMatchObject({
      key: 12,
      description: "Plain widget",
      quantity: "0.5",
      uom: "Pc",
      unitPrice: "Rp10.000",
      discountEnabled: false,
      discountPercent: "0",
      quotationItemNo: 3,
      quotationSubNo: null,
      lineKind: "quotation",
      groupKey: "",
      parentDescription: "",
      descriptionLines: ["Note"],
      aggregateKey: 4,
      quotedUnitPriceMinor: 10_000,
      remainingQuantityScaled: 5_000,
      matchOrigin: "manual",
    });
    expect(line.clientKey).toMatch(/^client:/);
  });

  it("materializes a sub leaf and falls back to the quoted quantity when availability is null", () => {
    const leafValue = leaf({
      ref: "2.1",
      itemNo: 2,
      subNo: 1,
      description: "Sub part",
      parentDescription: "Package",
      groupKey: "q:2",
      quotedQuantityScaled: 30_000,
      quotedUnitPriceMinor: 42_000,
      remainingQuantityScaled: null,
    });
    const line = lineFromLeaf(leafValue, IDR, 20);
    expect(line).toMatchObject({
      quantity: "3",
      unitPrice: "Rp42.000",
      quotationItemNo: 2,
      quotationSubNo: 1,
      groupKey: "q:2",
      parentDescription: "Package",
      remainingQuantityScaled: null,
      aggregateKey: null,
      matchOrigin: "manual",
    });
  });
});

describe("performance", () => {
  it("matches 200 lines against 200 leaves within 50ms and groups ghosts within 5ms", () => {
    const leaves = sourceLeaves(
      Array.from({ length: 200 }, (_, index) =>
        dto({
          QuotationItemNo: index + 1,
          QuotationSubNo: 1,
          LineLabel: `${index + 1}.1`,
          ParentDescription: `Package ${index + 1}`,
          Description: `Industrial component number ${index + 1} assembly kit`,
          UoM: "Pc",
        })
      )
    );
    const lines = Array.from({ length: 200 }, (_, index) =>
      poLine({
        key: index + 1,
        clientKey: `client:${index + 1}`,
        description: `Typed component ${index + 1} variant`,
        uom: "Pc",
      })
    );

    // Warm up so JIT compilation is not measured.
    matchLines(lines, leaves);
    ghostGroups(leaves, lines);

    const matchStart = performance.now();
    matchLines(lines, leaves);
    const matchMs = performance.now() - matchStart;
    expect(matchMs).toBeLessThan(50);

    const ghostStart = performance.now();
    ghostGroups(leaves, lines);
    const ghostMs = performance.now() - ghostStart;
    expect(ghostMs).toBeLessThan(5);
  });
});
