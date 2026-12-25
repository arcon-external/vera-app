// @vitest-environment jsdom
import { act, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";

// #728: count how many memoized line rows actually rendered in a commit,
// instead of timing a render. A React DevTools commit hook lets the test observe
// React's own PerformedWork flag on row fibers without a hook in shipped code.
interface FiberLike {
  elementType: unknown;
  flags: number;
  child: FiberLike | null;
  sibling: FiberLike | null;
}

const rowRenders = vi.hoisted(() => {
  const state = { count: 0, active: false };
  const isRowMemo = (fiber: FiberLike): boolean => {
    const memo = fiber.elementType as {
      $$typeof?: unknown;
      type?: unknown;
    } | null;
    if (typeof memo !== "object" || memo === null) return false;
    if (memo.$$typeof !== Symbol.for("react.memo")) return false;
    const inner = memo.type as { name?: unknown } | null | undefined;
    return typeof inner?.name === "string" && inner.name.endsWith("Row");
  };
  // React's PerformedWork flag is bit 0: a component that rendered this commit
  // carries it; a memoized row that bailed out does not.
  const walk = (fiber: FiberLike | null): void => {
    if (fiber === null) return;
    if (isRowMemo(fiber) && (fiber.flags & 1) !== 0) state.count += 1;
    walk(fiber.child);
    walk(fiber.sibling);
  };
  const hook = {
    supportsFiber: true,
    renderers: new Map<number, unknown>(),
    inject: () => 1,
    onCommitFiberRoot: (
      _rendererID: number,
      root: { current: unknown }
    ): void => {
      if (!state.active) return;
      walk(root.current as FiberLike);
    },
    onPostCommitFiberRoot: () => undefined,
    onCommitFiberUnmount: () => undefined,
  };
  (
    globalThis as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: unknown }
  ).__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook;
  return state;
});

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
  it("toggling one selection among 200 rows re-renders only the toggled row", () => {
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
    rowRenders.count = 0;
    rowRenders.active = true;
    const start = performance.now();
    try {
      for (let index = 0; index < toggles; index++) {
        act(() => target.click());
      }
    } finally {
      rowRenders.active = false;
    }
    const elapsed = performance.now() - start;
    const wallAverage = elapsed / toggles;
    const rowRendersPerToggle = rowRenders.count / toggles;
    // One selection toggle changes one row's `selected` prop. Every other row
    // must stay memoized: a broken memo re-renders all 200 rows per toggle.
    // The lower bound keeps a broken counter from passing silently.
    expect(
      rowRendersPerToggle,
      "the counter found no row renders — the fiber detection needs updating"
    ).toBeGreaterThanOrEqual(1);
    expect(rowRendersPerToggle).toBeLessThanOrEqual(2);
    // Wall time is only a generous hang sanity check, never a CPU budget: the
    // shared CI runner is 2-3x slower and previously failed the 16ms CPU gate.
    expect(wallAverage).toBeLessThan(500);
  });
});
