import { describe, expect, it } from "vitest";
import { planLineDelete } from "./lineDeletion";

const items = [{ key: 10 }, { key: 11 }, { key: 12 }, { key: 13 }];

describe("planLineDelete", () => {
  it("removes the selected lines and keeps the rest in order", () => {
    const plan = planLineDelete(items, new Set([11, 13]));
    expect(plan.remaining.map((i) => i.key)).toEqual([10, 12]);
    expect(plan.removedKeys).toEqual([11, 13]);
    expect(plan.keptKeys).toEqual([]);
  });

  it("keeps the first selected line when everything is selected", () => {
    const plan = planLineDelete(items, new Set([10, 11, 12, 13]));
    expect(plan.remaining.map((i) => i.key)).toEqual([10]);
    expect(plan.removedKeys).toEqual([11, 12, 13]);
    expect(plan.keptKeys).toEqual([10]);
  });

  it("ignores selected keys that are no longer lines", () => {
    const plan = planLineDelete(items, new Set([99]));
    expect(plan.remaining).toHaveLength(4);
    expect(plan.removedKeys).toEqual([]);
  });

  it("an empty selection changes nothing", () => {
    const plan = planLineDelete(items, new Set());
    expect(plan.remaining).toBe(items);
    expect(plan.removedKeys).toEqual([]);
  });

  it("with allowEmpty a full selection deletes every line", () => {
    const plan = planLineDelete(items, new Set([10, 11, 12, 13]), {
      allowEmpty: true,
    });
    expect(plan.remaining).toEqual([]);
    expect(plan.keptKeys).toEqual([]);
  });
});
