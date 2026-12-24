// @vitest-environment jsdom
import { act, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { EditorItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const UOMS = [
  { value: "Lot", label: "Lot" },
  { value: "Pc", label: "Pc" },
];

const noop = () => {};

const ITEMS: EditorItem[] = Array.from({ length: 200 }, (_, index) => ({
  key: index,
  no: index + 1,
  description: `Item ${index + 1}`,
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
}));

function Harness() {
  const [selected, setSelected] = useState<ReadonlySet<number>>(
    () => new Set<number>()
  );
  const onItemSelect = useCallback(
    (
      key: number,
      _index: number,
      gesture: { shift: boolean; toggle: boolean }
    ) => {
      setSelected((current) => {
        const next = new Set(current);
        if (gesture.toggle) {
          if (next.has(key)) next.delete(key);
          else next.add(key);
        } else {
          next.clear();
          next.add(key);
        }
        return next;
      });
    },
    []
  );
  return (
    <ItemEditor
      items={ITEMS}
      uomOptions={UOMS}
      mode="purchase-order"
      selectedItemKeys={selected}
      onItemSelect={onItemSelect}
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
  document.body.innerHTML = "";
});

describe("ItemEditor selection performance", () => {
  it("toggling one selection among 200 rows re-renders in under 16ms", () => {
    act(() => root.render(<Harness />));
    const checkbox = (rowNumber: number): HTMLInputElement => {
      const found = host.querySelector<HTMLInputElement>(
        `input[type="checkbox"][aria-label="Select line ${rowNumber}"]`
      );
      if (found === null) throw new Error(`no checkbox for row ${rowNumber}`);
      return found;
    };
    // Warm up React and JIT, and keep the selection non-empty so the rail
    // visibility itself is already steady during the measurement.
    const first = checkbox(1);
    const target = checkbox(100);
    act(() => first.click());
    // Warm up both toggle directions once without measuring.
    act(() => target.click());
    act(() => target.click());

    const toggles = 6;
    const cpuBefore = process.cpuUsage();
    const start = performance.now();
    for (let index = 0; index < toggles; index++) {
      act(() => target.click());
    }
    const elapsed = performance.now() - start;
    const cpu = process.cpuUsage(cpuBefore);
    // CPU time measures the render work itself; wall time also includes any
    // time this test is descheduled while sibling test workers run.
    const cpuAverage = (cpu.user + cpu.system) / 1000 / toggles;
    const wallAverage = elapsed / toggles;
    expect(cpuAverage).toBeLessThan(16);
    expect(wallAverage).toBeLessThan(120);
  });
});
