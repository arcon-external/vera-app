import { describe, expect, it } from "vitest";
import type { PurchaseOrderLine } from "./purchaseOrder";
import { canMovePoUnit, movePoUnit, planPoBlockMove } from "./poRowMoves";

// #746: Move up / Move down on purchase order rows. A plain or split line
// moves past one sibling at its level: inside its aggregate among that
// aggregate's lines, or at the top level, where a whole aggregate block is a
// single sibling. An aggregate header moves its whole block.

function line(key: number, overrides: Partial<PurchaseOrderLine> = {}): PurchaseOrderLine {
  return {
    key,
    clientKey: `client:${key}`,
    description: `L${key}`,
    quantity: "1",
    uom: "Pc",
    unitPrice: "$1.00",
    discountEnabled: false,
    discountPercent: "0",
    quotationItemNo: null,
    quotationSubNo: null,
    lineKind: "quotation",
    groupKey: "",
    parentDescription: "",
    descriptionLines: [],
    aggregateKey: null,
    ...overrides,
  };
}

const keys = (lines: PurchaseOrderLine[] | null) => lines?.map((entry) => entry.key) ?? null;

// 1 plain, 2+3 a split line "s", 4+5 aggregate 7, 6 plain.
const DOC = [
  line(1),
  line(2, { groupKey: "s" }),
  line(3, { groupKey: "s" }),
  line(4, { aggregateKey: 7 }),
  line(5, { aggregateKey: 7 }),
  line(6),
];

describe("movePoUnit", () => {
  it("a plain line swaps with a split line, which moves whole", () => {
    expect(keys(movePoUnit(DOC, { kind: "line", key: 1 }, 1))).toEqual([2, 3, 1, 4, 5, 6]);
    expect(keys(movePoUnit(DOC, { kind: "line", key: 2 }, -1))).toEqual([2, 3, 1, 4, 5, 6]);
  });

  it("at the top level an aggregate block is one sibling", () => {
    expect(keys(movePoUnit(DOC, { kind: "line", key: 6 }, -1))).toEqual([1, 2, 3, 6, 4, 5]);
    expect(keys(movePoUnit(DOC, { kind: "line", key: 2 }, 1))).toEqual([1, 4, 5, 2, 3, 6]);
  });

  it("a line inside an aggregate moves only among that aggregate's lines", () => {
    expect(keys(movePoUnit(DOC, { kind: "line", key: 5 }, -1))).toEqual([1, 2, 3, 5, 4, 6]);
    expect(movePoUnit(DOC, { kind: "line", key: 4 }, -1)).toBeNull();
    expect(movePoUnit(DOC, { kind: "line", key: 5 }, 1)).toBeNull();
  });

  it("an aggregate header moves its whole block", () => {
    expect(keys(movePoUnit(DOC, { kind: "aggregate", key: 7 }, -1))).toEqual([1, 4, 5, 2, 3, 6]);
    expect(keys(movePoUnit(DOC, { kind: "aggregate", key: 7 }, 1))).toEqual([1, 2, 3, 6, 4, 5]);
  });

  it("the edges are no-ops, reported as null", () => {
    expect(movePoUnit(DOC, { kind: "line", key: 1 }, -1)).toBeNull();
    expect(movePoUnit(DOC, { kind: "line", key: 6 }, 1)).toBeNull();
    expect(movePoUnit(DOC, { kind: "line", key: 99 }, 1)).toBeNull();
    expect(canMovePoUnit(DOC, { kind: "line", key: 1 }, -1)).toBe(false);
    expect(canMovePoUnit(DOC, { kind: "line", key: 1 }, 1)).toBe(true);
  });

  it("a quotation-numbered split (no stored group key) moves whole", () => {
    const doc = [
      line(1),
      line(2, { quotationItemNo: 3, quotationSubNo: 1 }),
      line(3, { quotationItemNo: 3, quotationSubNo: 2 }),
    ];
    expect(keys(movePoUnit(doc, { kind: "line", key: 3 }, -1))).toEqual([2, 3, 1]);
  });

  it("keeps each line object untouched", () => {
    const moved = movePoUnit(DOC, { kind: "line", key: 1 }, 1);
    expect(moved?.[2]).toBe(DOC[0]);
  });
});

// #746: the PO selection bar moves a contiguous same-parent block.
describe("planPoBlockMove", () => {
  // Editor view of DOC: items keyed by their group's first line.
  const items = [
    { key: 1, subItems: [] },
    {
      key: 2,
      subItems: [
        { id: 2, bullets: ["a", "b"] },
        { id: 3, bullets: [] },
      ],
    },
    { key: 4, subItems: [] },
    { key: 5, subItems: [] },
    { key: 6, subItems: [] },
  ];

  it("moves a contiguous block of top-level lines past the next sibling", () => {
    const plan = planPoBlockMove(DOC, items, ["item:1", "item:2"], 1);
    expect(keys(plan?.lines ?? null)).toEqual([4, 5, 1, 2, 3, 6]);
    expect(plan?.roots).toEqual(["item:1", "item:2"]);
  });

  it("refuses a block that is not contiguous, or spans two levels", () => {
    expect(planPoBlockMove(DOC, items, ["item:1", "item:6"], 1)).toBeNull();
    expect(planPoBlockMove(DOC, items, ["item:2", "item:4"], -1)).toBeNull();
  });

  it("moves lines inside one aggregate together", () => {
    const doc = [...DOC.slice(0, 5), line(8, { aggregateKey: 7 }), DOC[5]];
    const plan = planPoBlockMove(doc, items, ["item:5", "item:8"], -1);
    expect(keys(plan?.lines ?? null)).toEqual([1, 2, 3, 5, 8, 4, 6]);
  });

  it("moves a sub-item; the line is then named by its new first row", () => {
    const plan = planPoBlockMove(DOC, items, ["sub:2:3"], -1);
    expect(keys(plan?.lines ?? null)).toEqual([1, 3, 2, 4, 5, 6]);
    expect(plan?.roots).toEqual(["sub:3:3"]);
  });

  it("moves a sub-sub-item within its sub-item", () => {
    const plan = planPoBlockMove(DOC, items, ["subsub:2:2:1"], -1);
    expect(plan?.lines[1].descriptionLines).toEqual(["b", "a"]);
    expect(plan?.roots).toEqual(["subsub:2:2:0"]);
  });
});
