import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorItem, EditorSubItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";
import {
  LineDetailAnchor,
  captureReversalOrigin,
  pillBloomFrame,
  pillBloomReversalFrame,
  type PillBloomFrame,
  type PillBloomMetrics,
} from "./LineDetailPopover";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};

function line(overrides: Partial<EditorItem> = {}): EditorItem {
  return {
    key: 0,
    no: 1,
    description: "Cable tray",
    bullets: [],
    qty: "24",
    uom: "Lot",
    unitPrice: "185000",
    marginEnabled: true,
    marginPercent: "20",
    discountEnabled: false,
    discountPercent: "0",
    subItems: [],
    showSubPrices: false,
    ...overrides,
  };
}

function sub(overrides: Partial<EditorSubItem> = {}): EditorSubItem {
  return {
    id: 1,
    no: 1,
    description: "Enclosure",
    qty: "2",
    uom: "Pc",
    unitCost: "1000000",
    marginEnabled: true,
    marginPercent: "20",
    discountEnabled: true,
    discountPercent: "10",
    bullets: [],
    ...overrides,
  };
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
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mount(
  items: EditorItem[],
  extra: Partial<Parameters<typeof ItemEditor>[0]> = {}
): void {
  act(() =>
    root.render(
      <ItemEditor
        items={items}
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
        {...extra}
      />
    )
  );
}

function labelled<T extends HTMLElement = HTMLElement>(label: string): T {
  const found = host.querySelector<T>(`[aria-label="${label}"]`);
  if (found === null) throw new Error(`no control labelled ${label}`);
  return found;
}

function rowOf(key: number): HTMLElement {
  const found = host.querySelector<HTMLElement>(`[data-quote-line="${key}"]`);
  if (found === null) throw new Error(`no row ${key}`);
  return found;
}

function mouseOver(el: Element): void {
  act(() => {
    el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    el.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
  });
}

function mouseOut(el: Element): void {
  act(() => {
    el.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    el.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
  });
}

function bloomMetrics(
  overrides: Partial<PillBloomMetrics> = {}
): PillBloomMetrics {
  return {
    cardWidth: 240,
    cardHeight: 112,
    anchorWidth: 124,
    anchorHeight: 36,
    placement: "down",
    items: [
      { idx: 0, top: 10, bottom: 30 },
      { idx: 1, top: 34, bottom: 54 },
      { idx: 2, top: 58, bottom: 78 },
      { idx: 3, top: 82, bottom: 102 },
    ],
    ...overrides,
  };
}

function easeOutQuadTest(u: number): number {
  const c = Math.max(0, Math.min(1, u));
  const inv = 1 - c;
  return 1 - inv * inv;
}

function expectFiniteFrame(frame: PillBloomFrame): void {
  const numbers = [
    frame.elapsedMs,
    frame.wrapOpacity,
    frame.yShift,
    frame.scale,
    frame.tintOpacity,
    frame.contentOpacity,
    frame.curTop,
    frame.curRight,
    frame.curBottom,
    frame.curLeft,
    frame.curRadius,
    frame.originX,
    frame.originY,
    frame.bloomY,
    frame.lip.active,
    frame.lip.shiftY,
  ];
  frame.items.forEach((item) => {
    numbers.push(item.idx, item.opacity, item.shift);
  });
  for (const value of numbers) {
    expect(Number.isFinite(value)).toBe(true);
  }
  expect(frame.clipPath).not.toContain("NaN");
  expect(frame.clipPath).not.toContain("Infinity");
  expect(frame.shadow).not.toContain("NaN");
  expect(frame.shadow).not.toContain("Infinity");
}

function shellOf(row: HTMLElement, tone: string): HTMLElement | null {
  return row.querySelector<HTMLElement>(`[data-line-detail-shell="${tone}"]`);
}

function lipShiftY(el: HTMLElement): number {
  const match = /translate3d\(0(?:px)?,\s*([-\d.]+)px,\s*0(?:px)?\)/.exec(
    el.style.transform
  );
  if (match === null) {
    throw new Error(`unexpected lip transform ${el.style.transform}`);
  }
  return Number(match[1]);
}

function contentOf(card: HTMLElement): HTMLElement | null {
  return card.querySelector<HTMLElement>("dl")?.parentElement ?? null;
}

function syncCheck(shell: HTMLElement, content: HTMLElement): void {
  const expected = `inset(${shell.style.top} ${shell.style.right} ${shell.style.bottom} ${shell.style.left} round ${shell.style.borderRadius})`;
  if (content.style.clipPath === expected) return;
  const insets = [
    shell.style.top,
    shell.style.right,
    shell.style.bottom,
    shell.style.left,
  ].map((value) => parseFloat(value));
  expect(insets.every((value) => value === 0)).toBe(true);
  expect(shell.style.borderRadius).toBe("8px");
  expect(content.style.clipPath).toBe("inset(0px round 8px)");
}

interface VisualEdges {
  left: number;
  right: number;
  top: number;
  bottom: number;
  wrapOpacity: number;
  contentOpacity: number;
}

function readVisualEdges(container: HTMLElement, tone: string): VisualEdges {
  const card = container.querySelector<HTMLElement>(
    `[data-line-detail-card="${tone}"]`
  );
  if (card === null) throw new Error(`no card for ${tone}`);
  const shell = shellOf(container, tone);
  if (shell === null) throw new Error(`no shell for ${tone}`);
  const content = contentOf(card);
  if (content === null) throw new Error(`no content for ${tone}`);
  return {
    left: parseFloat(shell.style.left),
    right: parseFloat(shell.style.right),
    top: parseFloat(shell.style.top),
    bottom: parseFloat(shell.style.bottom),
    wrapOpacity: Number(card.style.opacity),
    contentOpacity: Number(content.style.opacity),
  };
}

function expectVisualContinuous(before: VisualEdges, after: VisualEdges): void {
  expect(Math.abs(after.left - before.left)).toBeLessThan(1);
  expect(Math.abs(after.right - before.right)).toBeLessThan(1);
  expect(Math.abs(after.top - before.top)).toBeLessThan(1);
  expect(Math.abs(after.bottom - before.bottom)).toBeLessThan(1);
  expect(Math.abs(after.wrapOpacity - before.wrapOpacity)).toBeLessThan(0.05);
  expect(Math.abs(after.contentOpacity - before.contentOpacity)).toBeLessThan(
    0.05
  );
}

describe("LineDetailPopover (#781)", () => {
  it("renders zero goo filter, zero bridge, zero ring and zero popover nodes when idle", () => {
    mount([
      line({ key: 0, no: 1 }),
      line({
        key: 1,
        no: 2,
        unitPrice: "",
        subItems: [sub({ id: 10, no: 1 }), sub({ id: 11, no: 2 })],
      }),
    ]);
    expect(host.querySelectorAll("#vera-droplet-goo")).toHaveLength(0);
    expect(host.querySelectorAll("filter")).toHaveLength(0);
    expect(host.querySelectorAll("feGaussianBlur")).toHaveLength(0);
    expect(host.querySelectorAll("[data-line-detail-card]")).toHaveLength(0);
    expect(host.querySelectorAll("[data-line-detail-shell]")).toHaveLength(0);
    expect(host.querySelectorAll("[data-line-detail-bridge]")).toHaveLength(0);
    expect(host.querySelectorAll("[data-line-detail-ring]")).toHaveLength(0);
    expect(host.querySelectorAll("[data-line-detail-popover]")).toHaveLength(0);
    expect(host.querySelectorAll("[data-line-detail-dot]")).toHaveLength(0);
  });

  it("renders full-width stacked card lips on enabled anchors only and zero corner dots", () => {
    mount([
      line({
        key: 0,
        no: 1,
        unitPrice: "185000",
        marginEnabled: true,
        marginPercent: "20",
        discountEnabled: true,
        discountPercent: "5",
      }),
      line({
        key: 1,
        no: 2,
        unitPrice: "185000",
        marginEnabled: false,
        marginPercent: "20",
        discountEnabled: false,
        discountPercent: "10",
      }),
      line({
        key: 2,
        no: 3,
        unitPrice: "0",
        marginEnabled: true,
        marginPercent: "20",
        discountEnabled: true,
        discountPercent: "0",
      }),
    ]);

    expect(host.querySelectorAll("[data-line-detail-dot]")).toHaveLength(0);

    const activeRow = rowOf(0);
    const lips = [
      activeRow.querySelector<HTMLElement>('[data-line-detail-lip="unitCost"]'),
      activeRow.querySelector<HTMLElement>('[data-line-detail-lip="discount"]'),
      activeRow.querySelector<HTMLElement>('[data-line-detail-lip="sellsFor"]'),
    ];
    lips.forEach((lip) => {
      expect(lip).not.toBeNull();
      expect(lip?.getAttribute("aria-hidden")).toBe("true");
      expect(lip?.getAttribute("style")).toBeNull();
      expect(lip?.children).toHaveLength(0);
      expect(lip?.className).toContain("pointer-events-none");
      expect(lip?.className).toContain("absolute");
      expect(lip?.className).toContain("inset-x-[4px]");
      expect(lip?.className).toContain("-bottom-[3px]");
      expect(lip?.className).toContain("z-0");
      expect(lip?.className).toContain("h-[9px]");
      expect(lip?.className).toContain("rounded-b-[6px]");
      expect(lip?.className).toContain("border-x");
      expect(lip?.className).toContain("border-b");
      expect(lip?.className).toContain("border-[#dcdad1]");
      expect(lip?.className).toContain("bg-[#f8f7f3]");
      expect(lip?.className).toContain(
        "shadow-[0_1px_2px_rgba(24,24,20,0.05)]"
      );
      expect(lip?.className).not.toContain("gradient");
    });
    expect(activeRow.querySelectorAll("[data-line-detail-lip]")).toHaveLength(3);
    const unitAnchor = activeRow.querySelector<HTMLElement>(
      '[data-line-detail-anchor="unitCost"]'
    )!;
    const unitCellWrapper = unitAnchor.querySelector<HTMLElement>(
      ".relative.z-10.w-full"
    );
    expect(unitCellWrapper).not.toBeNull();
    expect(lips[0]?.parentElement).toBe(unitAnchor);
    expect(unitCellWrapper?.contains(lips[0] ?? null)).toBe(false);

    const disabledRow = rowOf(1);
    expect(
      disabledRow.querySelector('[data-line-detail-lip="unitCost"]')
    ).toBeNull();
    expect(
      disabledRow.querySelector('[data-line-detail-lip="discount"]')
    ).toBeNull();
    expect(
      disabledRow.querySelector('[data-line-detail-lip="sellsFor"]')
    ).not.toBeNull();
    expect(disabledRow.querySelectorAll("[data-line-detail-lip]")).toHaveLength(1);

    const zeroRow = rowOf(2);
    expect(zeroRow.querySelector('[data-line-detail-lip="unitCost"]')).toBeNull();
    expect(zeroRow.querySelector('[data-line-detail-lip="discount"]')).toBeNull();
    expect(
      zeroRow.querySelector('[data-line-detail-lip="sellsFor"]')
    ).not.toBeNull();
    expect(zeroRow.querySelectorAll("[data-line-detail-lip]")).toHaveLength(1);
    expect(host.querySelectorAll("[data-line-detail-dot]")).toHaveLength(0);
  });

  it("drives the stacked card lip directly through rAF on open, close and reversal", () => {
    vi.useFakeTimers();
    const card = {
      rows: [{ label: "Unit cost", value: "Rp100.000" }],
    };
    act(() =>
      root.render(
        <LineDetailAnchor tone="unitCost" enabled touchToggle card={card}>
          <span data-testid="lip-trigger">trigger</span>
        </LineDetailAnchor>
      )
    );
    const trigger = host.querySelector<HTMLElement>('[data-testid="lip-trigger"]')!;
    const lip = host.querySelector<HTMLElement>('[data-line-detail-lip="unitCost"]')!;
    expect(lip.getAttribute("style")).toBeNull();
    const toggle = () => {
      act(() => {
        trigger.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
        trigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    };

    toggle();
    expect(lipShiftY(lip)).toBe(0);
    expect(lip.style.backgroundColor).toBe("rgb(248, 247, 243)");
    expect(lip.style.borderColor).toBe("rgb(220, 218, 209)");
    expect(lip.style.willChange).toBe(
      "transform, background-color, border-color"
    );

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(lipShiftY(lip)).toBeCloseTo(0.65, 2);
    expect(lip.style.backgroundColor).toBe("rgb(253, 252, 251)");
    expect(lip.style.borderColor).toContain("rgba(108, 144, 140");

    act(() => {
      vi.advanceTimersByTime(64);
    });
    expect(lipShiftY(lip)).toBe(1);
    expect(lip.style.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(lip.style.borderColor).toBe("rgba(46, 104, 102, 0.55)");

    act(() => {
      vi.advanceTimersByTime(240);
    });
    expect(host.querySelector('[data-line-detail-card="unitCost"]')).not.toBeNull();
    expect(lip.style.willChange).toBe("");
    expect(lipShiftY(lip)).toBe(1);
    expect(lip.style.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(lip.style.borderColor).toBe("rgba(46, 104, 102, 0.55)");

    toggle();
    expect(host.querySelector('[data-line-detail-card="unitCost"]')).not.toBeNull();
    expect(lip.style.willChange).toBe(
      "transform, background-color, border-color"
    );
    expect(lipShiftY(lip)).toBe(1);

    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(lipShiftY(lip)).toBeCloseTo(0.83, 2);
    expect(lip.style.backgroundColor).toBe("rgb(254, 254, 253)");
    expect(lip.style.borderColor).toContain("rgba(75, 123, 120");
    const lipBeforeReversal = lip.style.transform;
    const lipBackgroundBeforeReversal = lip.style.backgroundColor;
    const lipBorderBeforeReversal = lip.style.borderColor;
    const shiftBeforeReversal = lipShiftY(lip);

    toggle();
    expect(host.querySelector('[data-line-detail-card="unitCost"]')).not.toBeNull();
    expect(lip.style.transform).toBe(lipBeforeReversal);
    expect(lip.style.backgroundColor).toBe(lipBackgroundBeforeReversal);
    expect(lip.style.borderColor).toBe(lipBorderBeforeReversal);

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(lipShiftY(lip)).toBeCloseTo(0.89, 2);
    expect(lipShiftY(lip)).toBeGreaterThan(shiftBeforeReversal);
    expect(lip.style.backgroundColor).toBe("rgb(254, 254, 254)");
    expect(lip.style.borderColor).toContain("rgba(66, 117, 114");

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(host.querySelector('[data-line-detail-card="unitCost"]')).not.toBeNull();
    expect(lipShiftY(lip)).toBe(1);
    expect(lip.style.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(lip.style.borderColor).toBe("rgba(46, 104, 102, 0.55)");
    expect(lip.style.willChange).toBe("");
    expect(host.querySelectorAll("[data-line-detail-dot]")).toHaveLength(0);
  });

  it("keeps the sells-for box and lip strictly neutral across surplus, loss and break-even rows", () => {
    mount([
      line({ key: 0, no: 1, qty: "2", unitPrice: "100000", marginEnabled: true, marginPercent: "20" }),
      line({
        key: 1,
        no: 2,
        qty: "2",
        unitPrice: "100000",
        marginEnabled: false,
        discountEnabled: true,
        discountPercent: "10",
      }),
      line({ key: 2, no: 3, qty: "2", unitPrice: "100000", marginEnabled: false }),
    ]);

    for (const key of [0, 1, 2]) {
      const row = rowOf(key);
      const box = row.querySelector<HTMLElement>("[data-quote-sells-for]");
      const lip = row.querySelector<HTMLElement>('[data-line-detail-lip="sellsFor"]');
      expect(box).not.toBeNull();
      expect(box?.className).toContain("border-dashed");
      expect(box?.className).toContain("border-ink-300/80");
      expect(box?.className).toContain("bg-[#fdfcfa]");
      expect(box?.className).not.toContain("bg-paper/45");
      expect(box?.className).not.toMatch(/danger|success/);
      expect(lip).not.toBeNull();
      expect(lip?.className).toContain("bg-[#f8f7f3]");
      expect(lip?.className).not.toMatch(/danger|success/);
      expect(row.querySelector('[data-line-detail-dot="sellsFor"]')).toBeNull();
    }
  });

  it("opens after the 55ms hover intent delay with Dynamic Pill Bloom and shows exact Unit cost and Discount breakdowns", () => {
    vi.useFakeTimers();
    mount([
      line({
        key: 0,
        no: 1,
        qty: "16",
        uom: "m2",
        unitPrice: "275000",
        marginEnabled: true,
        marginPercent: "15",
        discountEnabled: true,
        discountPercent: "20",
      }),
      line({
        key: 1,
        no: 2,
        qty: "1",
        uom: "Pc",
        unitPrice: "100000",
        marginEnabled: false,
        discountEnabled: true,
        discountPercent: "10",
      }),
    ]);

    const row = rowOf(0);
    const unitAnchor = row.querySelector<HTMLElement>('[data-line-detail-anchor="unitCost"]')!;
    mouseOver(unitAnchor);
    act(() => {
      vi.advanceTimersByTime(54);
    });
    expect(row.querySelector('[data-line-detail-card="unitCost"]')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    const unitCard = row.querySelector<HTMLElement>('[data-line-detail-card="unitCost"]');
    expect(unitCard).not.toBeNull();
    expect(unitCard?.textContent).toContain("Unit cost");
    expect(unitCard?.textContent).toContain("Rp275.000");
    expect(unitCard?.textContent).toContain("Margin (+15%)");
    expect(unitCard?.textContent).toContain("+Rp41.250");
    expect(unitCard?.textContent).toContain("After margin");
    expect(unitCard?.textContent).toContain("Rp316.250");
    expect(unitCard?.className).toBe("relative w-60");
    expect(unitCard?.getAttribute("role")).toBe("tooltip");
    const unitPopover = () =>
      row.querySelector<HTMLElement>('[data-line-detail-popover="unitCost"]')!;
    const unitLip = () =>
      row.querySelector<HTMLElement>('[data-line-detail-lip="unitCost"]')!;
    const shell = () => shellOf(row, "unitCost");
    const content = () => contentOf(unitCard!);
    expect(host.querySelectorAll("[data-line-detail-dot]")).toHaveLength(0);
    expect(unitLip()).not.toBeNull();
    expect(row.querySelector('[data-line-detail-bridge="unitCost"]')).toBeNull();
    expect(row.querySelector('[data-line-detail-ring="unitCost"]')).toBeNull();
    expect(unitCard?.querySelector("filter")).toBeNull();
    expect(unitPopover().style.pointerEvents).toBe("none");
    expect(Number(unitCard?.style.opacity)).toBe(0);
    expect(unitCard?.style.willChange).toBe("transform, opacity");
    expect(unitLip().style.willChange).toBe(
      "transform, background-color, border-color"
    );
    expect(lipShiftY(unitLip())).toBe(0);
    expect(unitLip().style.backgroundColor).toBe("rgb(248, 247, 243)");
    expect(unitLip().style.borderColor).toBe("rgb(220, 218, 209)");
    expect(shell()?.className).toContain("pointer-events-none");
    expect(shell()?.className).toContain("absolute inset-0");
    expect(shell()?.className).toContain("rounded-lg");
    expect(shell()?.className).toContain("border-rule");
    expect(shell()?.className).toContain("bg-white");
    expect(shell()?.className).toContain("shadow-pop");
    expect(shell()?.className).toContain("overflow-hidden");
    expect(shell()?.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    expect(shell()?.firstElementChild?.getAttribute("style")).toContain("opacity");
    expect(unitCard?.querySelectorAll("svg")).toHaveLength(0);

    act(() => {
      vi.advanceTimersByTime(40);
    });
    expect(lipShiftY(unitLip())).toBeCloseTo(0.91, 2);
    expect(unitLip().style.backgroundColor).not.toBe("rgb(248, 247, 243)");
    expect(unitLip().style.borderColor).toContain("rgba(");
    expect(unitPopover().style.pointerEvents).toBe("none");
    expect(Number(unitCard?.style.opacity)).toBeCloseTo(1, 5);

    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(Number(unitCard?.style.opacity)).toBe(1);
    expect(lipShiftY(unitLip())).toBe(1);
    const cascadeRows = unitCard!.querySelectorAll<HTMLElement>("[data-cascade-item]");
    expect(cascadeRows).toHaveLength(3);
    cascadeRows.forEach((item) => {
      expect(Number(item.style.opacity)).toBe(0);
    });

    act(() => {
      vi.advanceTimersByTime(64);
    });
    expect(unitPopover().style.pointerEvents).toBe("");
    expect(Number(cascadeRows[0].style.opacity)).toBeGreaterThan(0);
    expect(Number(cascadeRows[2].style.opacity)).toBe(0);
    expect(lipShiftY(unitLip())).toBe(1);
    expect(unitLip().style.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(unitLip().style.borderColor).toBe("rgba(46, 104, 102, 0.55)");
    const activeShell = shell()!;
    expect(activeShell.style.boxShadow).toMatch(/rgba\(50,\s*44,\s*30/);
    expect(content()?.className).toContain("relative p-2.5");
    syncCheck(activeShell, content()!);
    syncCheck(shell()!, content()!);

    act(() => {
      vi.advanceTimersByTime(48);
    });
    expect(unitPopover().style.pointerEvents).toBe("");
    expect(Number(cascadeRows[0].style.opacity)).toBeGreaterThan(0.9);
    expect(Number(cascadeRows[2].style.opacity)).toBeLessThan(
      Number(cascadeRows[0].style.opacity)
    );
    syncCheck(shell()!, content()!);

    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(unitCard?.style.willChange).toBe("");
    expect(unitLip().style.willChange).toBe("");
    expect(unitPopover().style.pointerEvents).toBe("");
    expect(unitCard?.style.transform).toContain("scale(1");
    expect(Number(unitCard?.style.opacity)).toBe(1);
    expect(shell()?.style.boxShadow).toBe("");
    expect(shell()?.firstElementChild?.getAttribute("style")).toContain("opacity: 0");
    syncCheck(shell()!, content()!);
    expect(lipShiftY(unitLip())).toBe(1);
    expect(unitLip().style.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(unitLip().style.borderColor).toBe("rgba(46, 104, 102, 0.55)");
    cascadeRows.forEach((item) => {
      expect(Number(item.style.opacity)).toBe(1);
      expect(item.style.transform).toBe("");
    });

    mouseOut(unitAnchor);
    act(() => {
      vi.advanceTimersByTime(64);
    });
    expect(row.querySelector('[data-line-detail-card="unitCost"]')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(row.querySelector('[data-line-detail-card="unitCost"]')).not.toBeNull();
    expect(unitPopover().style.pointerEvents).toBe("none");
    expect(unitCard?.style.willChange).toBe("transform, opacity");
    expect(unitLip().style.willChange).toBe(
      "transform, background-color, border-color"
    );
    expect(lipShiftY(unitLip())).toBe(1);

    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(Number(content()?.style.opacity)).toBe(0);
    expect(Number(cascadeRows[0].style.opacity)).toBe(1);
    expect(Number(cascadeRows[2].style.opacity)).toBe(1);
    expect(unitPopover().style.pointerEvents).toBe("none");
    expect(lipShiftY(unitLip())).toBeGreaterThan(0);
    expect(lipShiftY(unitLip())).toBeLessThan(1);

    const closingShell = shell()!;
    expect(closingShell.style.boxShadow).toMatch(/rgba\(50,\s*44,\s*30/);

    act(() => {
      vi.advanceTimersByTime(130);
    });
    expect(row.querySelector('[data-line-detail-card="unitCost"]')).toBeNull();
    expect(unitLip().style.transform).toBe("");
    expect(unitLip().style.backgroundColor).toBe("");
    expect(unitLip().style.borderColor).toBe("");
    expect(unitLip().style.willChange).toBe("");
    expect(row.querySelector('[data-line-detail-bridge="unitCost"]')).toBeNull();
    expect(row.querySelector('[data-line-detail-ring="unitCost"]')).toBeNull();

    const discountAnchor = row.querySelector<HTMLElement>('[data-line-detail-anchor="discount"]')!;
    mouseOver(discountAnchor);
    act(() => {
      vi.advanceTimersByTime(55);
    });
    const discountCard = row.querySelector<HTMLElement>('[data-line-detail-card="discount"]');
    expect(discountCard?.textContent).toContain("List total (16 m²)");
    expect(discountCard?.textContent).toContain("Rp5.060.000");
    expect(discountCard?.textContent).toContain("Discount (−20%)");
    expect(discountCard?.textContent).toContain("−Rp1.012.000");
    expect(discountCard?.textContent).toContain("After discount");
    expect(discountCard?.textContent).toContain("Rp4.048.000");
    expect(discountCard?.textContent).toContain("Per unit");
    expect(discountCard?.textContent).toContain("Rp253.000 / m²");
    expect(discountCard?.querySelectorAll("[data-cascade-item]")).toHaveLength(4);
    mouseOut(discountAnchor);
    act(() => {
      vi.advanceTimersByTime(65);
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(row.querySelector('[data-line-detail-card="discount"]')).toBeNull();

    const singleRow = rowOf(1);
    const singleDiscount = singleRow.querySelector<HTMLElement>('[data-line-detail-anchor="discount"]')!;
    mouseOver(singleDiscount);
    act(() => {
      vi.advanceTimersByTime(55);
    });
    const singleCard = singleRow.querySelector<HTMLElement>('[data-line-detail-card="discount"]');
    expect(singleCard?.textContent).toContain("List total (1 Pc)");
    expect(singleCard?.textContent).toContain("After discount");
    expect(singleCard?.textContent).toContain("Rp90.000");
    expect(singleCard?.textContent).not.toContain("Per unit");
  });

  it("opens immediately on keyboard focus and renders surplus, loss and break-even profit pills on plain lines, sub-items and package parents", () => {
    mount([
      line({ key: 0, no: 1, qty: "2", unitPrice: "100000", marginEnabled: true, marginPercent: "20" }),
      line({
        key: 1,
        no: 2,
        qty: "2",
        unitPrice: "100000",
        marginEnabled: false,
        discountEnabled: true,
        discountPercent: "10",
      }),
      line({ key: 2, no: 3, qty: "2", unitPrice: "100000", marginEnabled: false }),
      line({
        key: 3,
        no: 4,
        unitPrice: "",
        subItems: [
          sub({ id: 1, no: 1, qty: "2", unitCost: "1000000", marginEnabled: true, marginPercent: "20", discountEnabled: true, discountPercent: "10" }),
        ],
      }),
    ]);

    const surplusSells = rowOf(0).querySelector<HTMLElement>("[data-quote-sells-for]")!;
    expect(surplusSells.getAttribute("tabindex")).toBe("0");
    expect(surplusSells.getAttribute("role")).toBe("region");
    act(() => surplusSells.focus());
    const surplusCard = rowOf(0).querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')!;
    expect(surplusSells.getAttribute("aria-describedby")).toBe(surplusCard.id);
    expect(surplusCard.textContent).toContain("Sell unit");
    expect(surplusCard.textContent).toContain("Rp120.000");
    expect(surplusCard.textContent).toContain("Total cost");
    expect(surplusCard.textContent).toContain("Rp200.000");
    expect(surplusCard.textContent).toContain("Line total");
    expect(surplusCard.textContent).toContain("Rp240.000");
    const surplusPill = surplusCard.querySelector<HTMLElement>('[data-profit-pill="surplus"]')!;
    expect(surplusPill.textContent).toContain("+Rp40.000");
    expect(surplusPill.className).toContain("bg-success-50");
    expect(surplusPill.className).toContain("text-success-700");
    expect(surplusCard.querySelectorAll("[data-cascade-item]")).toHaveLength(4);
    expect(surplusCard.querySelector<HTMLElement>('[data-cascade-item="3"]')?.textContent).toContain("+Rp40.000");

    const lossSells = rowOf(1).querySelector<HTMLElement>("[data-quote-sells-for]")!;
    act(() => lossSells.focus());
    const lossPill = rowOf(1).querySelector<HTMLElement>('[data-profit-pill="loss"]')!;
    expect(lossPill.textContent).toContain("−Rp20.000");
    expect(lossPill.className).toContain("bg-danger-50");
    expect(lossPill.className).toContain("text-danger-700");

    const evenSells = rowOf(2).querySelector<HTMLElement>("[data-quote-sells-for]")!;
    act(() => evenSells.focus());
    const evenPill = rowOf(2).querySelector<HTMLElement>('[data-profit-pill="neutral"]')!;
    expect(evenPill.textContent).toContain("Rp0 · Break-even");
    expect(evenPill.className).toContain("bg-paper-subtle/70");
    expect(evenPill.className).toContain("text-ink-600");

    const pkgRow = rowOf(3);
    const pkgSells = pkgRow.querySelector<HTMLElement>('[aria-label^="Sells for line 4:"]')!;
    act(() => pkgSells.focus());
    const pkgCard = pkgRow.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')!;
    expect(pkgCard.textContent).toContain("Total cost");
    expect(pkgCard.textContent).toContain("Rp2.000.000");
    expect(pkgCard.textContent).toContain("Blended margin");
    expect(pkgCard.textContent).toContain("8%");
    expect(pkgCard.textContent).toContain("Line total");
    expect(pkgCard.textContent).toContain("Rp2.160.000");
    expect(pkgCard.querySelector('[data-profit-pill="surplus"]')?.textContent).toContain("+Rp160.000");

    const subRow = pkgRow.querySelector<HTMLElement>("[data-quote-sub-row]")!;
    expect(subRow.className).not.toContain("z-20");
    const subUnit = labelled<HTMLInputElement>("Unit cost for sub-item 1 of line 4");
    act(() => subUnit.focus());
    const subUnitCard = subRow.querySelector<HTMLElement>('[data-line-detail-card="unitCost"]')!;
    expect(subUnitCard.textContent).toContain("After margin");
    expect(subUnitCard.textContent).toContain("Rp1.200.000");
    expect(pkgRow.classList.contains("z-20")).toBe(true);
  });

  it("toggles Sells for open and closed on tap/click and closes on Escape or outside click", () => {
    mount([line({ key: 0, no: 1 })]);
    const row = rowOf(0);
    const sells = row.querySelector<HTMLElement>("[data-quote-sells-for]")!;

    act(() => {
      sells.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      sells.click();
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(row.classList.contains("z-20")).toBe(true);

    act(() => {
      sells.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();
    expect(row.classList.contains("z-20")).toBe(false);

    act(() => {
      sells.click();
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();

    act(() => {
      sells.click();
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();

    act(() => {
      sells.click();
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    act(() => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();
  });

  it("flips upward when less than 180px of viewport space remains below the anchor", () => {
    vi.useFakeTimers();
    mount([line({ key: 0, no: 1 })]);
    const row = rowOf(0);
    const anchor = row.querySelector<HTMLElement>('[data-line-detail-anchor="sellsFor"]')!;
    const sells = row.querySelector<HTMLElement>("[data-quote-sells-for]")!;

    vi.spyOn(window, "innerHeight", "get").mockReturnValue(800);
    vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue({
      top: 640,
      bottom: 676,
      left: 700,
      right: 840,
      width: 140,
      height: 36,
      x: 700,
      y: 640,
      toJSON: () => ({}),
    } as DOMRect);
    const lip = row.querySelector<HTMLElement>('[data-line-detail-lip="sellsFor"]')!;
    expect(lip.getAttribute("style")).toBeNull();
    expect(lip.className).toContain("-bottom-[3px]");

    act(() => sells.focus());
    expect(lipShiftY(lip)).toBe(0);
    expect(lip.style.backgroundColor).toBe("rgb(248, 247, 243)");
    act(() => {
      vi.advanceTimersByTime(100);
    });
    const popover = row.querySelector<HTMLElement>('[data-line-detail-popover="sellsFor"]')!;
    const card = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')!;
    const shell = shellOf(row, "sellsFor")!;
    expect(popover.getAttribute("data-placement")).toBe("up");
    expect(popover.className).toContain("bottom-full");
    expect(popover.className).toContain("mb-2.5");
    expect(card.getAttribute("data-placement")).toBe("up");
    expect(card.style.transformOrigin).toMatch(/170(\.0)?px 112(\.0)?px/);
    expect(parseFloat(shell.style.top)).toBeGreaterThan(0);
    expect(parseFloat(shell.style.bottom)).toBe(0);
    expect(lipShiftY(lip)).toBe(1);
    expect(lip.style.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(lip.style.borderColor).toBe("rgba(46, 104, 102, 0.55)");
    expect(lip.parentElement).toBe(anchor);
    expect(popover.contains(lip)).toBe(false);
    expect(row.querySelector('[data-line-detail-bridge="sellsFor"]')).toBeNull();
    expect(row.querySelector('[data-line-detail-ring="sellsFor"]')).toBeNull();
    expect(card.querySelector("filter")).toBeNull();
    expect(row.querySelectorAll("[data-line-detail-dot]")).toHaveLength(0);
    syncCheck(shell, contentOf(card)!);
  });

  it("choreographs pillBloomFrame immediate bloom, lip rise, deceleration tail, horizontal clearance and zero sliced text", () => {
    const metrics = bloomMetrics();
    const zero = pillBloomFrame("opening", 0, metrics);
    expect(zero.lip).toEqual({ active: 0, shiftY: 0 });
    expect(zero.wrapOpacity).toBe(0);
    expect(zero.items.every((item) => item.opacity === 0)).toBe(true);
    expect(zero.originX).toBe(178);
    expect(zero.originY).toBe(0);
    expect(zero.curLeft).toBe(148);
    expect(zero.curRight).toBe(32);
    expect(zero.curBottom).toBe(96);
    expect(zero.curRadius).toBe(22);
    expect(zero.contentOpacity).toBe(1);
    expect(zero.scale).toBeCloseTo(0.982, 5);
    expect(zero.yShift).toBeCloseTo(-4.5, 5);

    const lipMid = pillBloomFrame("opening", 35, metrics);
    expect(lipMid.lip.active).toBeCloseTo(1 - Math.pow(0.5, 4), 5);
    expect(lipMid.lip.shiftY).toBeCloseTo(lipMid.lip.active, 9);
    expect(pillBloomFrame("opening", 70, metrics).lip).toEqual({
      active: 1,
      shiftY: 1,
    });

    expect(pillBloomFrame("opening", 9, metrics).wrapOpacity).toBeCloseTo(0.5, 5);
    expect(pillBloomFrame("opening", 17, metrics).wrapOpacity).toBeCloseTo(
      17 / 18,
      5
    );
    expect(pillBloomFrame("opening", 18, metrics).wrapOpacity).toBe(1);

    const early = pillBloomFrame("opening", 112, metrics);
    expect(early.bloomY).toBeGreaterThan(0.72);
    expect(early.bloomY).toBeLessThan(0.85);
    expect(early.curLeft).toBeLessThan(8);
    expect(early.curRight).toBeLessThan(8);
    const expandX = 1 - early.curLeft / 148;
    expect(expandX).toBeGreaterThan(early.bloomY);
    expect(early.items[0].opacity).toBeGreaterThan(0.5);
    expect(early.items[2].opacity).toBe(0);
    const tailStart = early.bloomY;
    const full = pillBloomFrame("opening", 295, metrics);
    expect(1 - tailStart).toBeLessThan(tailStart / 3);

    const mid = pillBloomFrame("opening", 209, metrics);
    expect(mid.bloomY).toBeGreaterThan(0.92);
    expect(mid.bloomY).toBeLessThan(1);
    expect(mid.lip).toEqual({ active: 1, shiftY: 1 });

    let firstHoriz = -1;
    let firstRow = -1;
    for (let t = 0; t <= 295; t += 1) {
      const frame = pillBloomFrame("opening", t, metrics);
      const horiz =
        frame.curLeft <= 8 + 1e-9 && frame.curRight <= 8 + 1e-9;
      if (horiz && firstHoriz < 0) firstHoriz = t;
      const anyVisible = frame.items.some((item) => item.opacity > 0);
      if (anyVisible && firstRow < 0) firstRow = t;
      if (frame.curLeft > 10 || frame.curRight > 10) {
        expect(frame.items.every((item) => item.opacity === 0)).toBe(true);
      }
      if (t < 18) {
        expect(frame.wrapOpacity).toBeCloseTo(t / 18, 6);
        expect(frame.items.every((item) => item.opacity === 0)).toBe(true);
      }
      frame.items.forEach((item, index) => {
        const source = metrics.items[index];
        const vert =
          metrics.cardHeight - frame.curBottom >=
          source.bottom + 2 - 1e-9;
        if (item.opacity > 0) {
          expect(horiz).toBe(true);
          expect(vert).toBe(true);
        }
        expect(item.opacity).toBeGreaterThanOrEqual(0);
        expect(item.opacity).toBeLessThanOrEqual(1);
      });
    }
    expect(firstHoriz).toBeGreaterThan(0);
    expect(firstRow).toBeGreaterThanOrEqual(firstHoriz);
    expect(firstRow).toBeGreaterThan(0);

    expect(full.wrapOpacity).toBe(1);
    expect(full.yShift).toBe(0);
    expect(full.scale).toBe(1);
    expect(full.curTop).toBe(0);
    expect(full.curRight).toBe(0);
    expect(full.curBottom).toBe(0);
    expect(full.curLeft).toBe(0);
    expect(full.curRadius).toBe(8);
    expect(full.tintOpacity).toBe(0);
    expect(full.contentOpacity).toBe(1);
    expect(full.bloomY).toBe(1);
    expect(full.lip).toEqual({ active: 1, shiftY: 1 });
    expect(full.clipPath).toBe("inset(0.00px 0.00px 0.00px 0.00px round 8.00px)");
    expect(full.shadow).toContain("rgba(50,44,30,0.120)");
    expect(full.shadow).toContain("0 2px 8px rgba(50,44,30,0.060)");
    full.items.forEach((item) => {
      expect(item.opacity).toBe(1);
      expect(item.shift).toBe(0);
    });
  });

  it("adds one whisper-soft settle bounce on opening and lands without secondary oscillation", () => {
    const metrics = bloomMetrics();
    const frames: PillBloomFrame[] = [];
    for (let t = 0; t <= 295; t += 1) {
      frames.push(pillBloomFrame("opening", t, metrics));
    }
    let maxScale = 0;
    let maxScaleT = 0;
    let maxShift = -Infinity;
    let maxShiftT = 0;
    for (let t = 0; t <= 295; t += 1) {
      const frame = frames[t];
      if (frame.scale > maxScale) {
        maxScale = frame.scale;
        maxScaleT = t;
      }
      if (frame.yShift > maxShift) {
        maxShift = frame.yShift;
        maxShiftT = t;
      }
    }
    expect(maxScale).toBeGreaterThan(1);
    expect(maxScale).toBeLessThanOrEqual(1.015);
    expect(maxShift).toBeGreaterThan(0);
    expect(maxShift).toBeLessThanOrEqual(2);
    expect(maxScaleT).toBeGreaterThanOrEqual(160);
    expect(maxScaleT).toBeLessThanOrEqual(190);
    expect(maxShiftT).toBeGreaterThanOrEqual(160);
    expect(maxShiftT).toBeLessThanOrEqual(195);
    expect(frames[0].scale).toBeCloseTo(0.982, 5);
    expect(frames[295].scale).toBe(1);
    expect(frames[295].yShift).toBe(0);
    expect(frames[110].scale).toBeLessThanOrEqual(1);
    let scalePeaks = 0;
    for (let t = 1; t < 295; t += 1) {
      const prev = frames[t - 1].scale;
      const curr = frames[t].scale;
      const next = frames[t + 1].scale;
      if (curr > prev + 1e-12 && curr >= next - 1e-12 && curr > 1) {
        scalePeaks += 1;
      }
    }
    expect(scalePeaks).toBeLessThanOrEqual(1);
    for (let t = maxScaleT + 1; t <= 295; t += 1) {
      expect(frames[t].scale).toBeLessThanOrEqual(frames[t - 1].scale + 1e-9);
    }
    const positiveShifts = frames.filter((frame) => frame.yShift > 0);
    expect(positiveShifts.length).toBeGreaterThan(10);
    for (let t = maxShiftT + 1; t <= 294; t += 1) {
      expect(frames[t].yShift).toBeLessThanOrEqual(frames[t - 1].yShift + 1e-9);
      expect(frames[t].yShift).toBeGreaterThan(0);
    }
    expect(frames[295].yShift).toBe(0);
  });

  it("closes with accelerating contraction, fast content dissolve in 40ms and lip retraction over 145ms", () => {
    const metrics = bloomMetrics();
    const start = pillBloomFrame("closing", 0, metrics);
    expect(start.contentOpacity).toBe(1);
    expect(start.wrapOpacity).toBe(1);
    expect(start.curLeft).toBe(0);
    expect(start.curRight).toBe(0);
    expect(start.curTop).toBe(0);
    expect(start.curBottom).toBe(0);
    expect(start.curRadius).toBe(8);
    expect(start.yShift).toBe(0);
    expect(start.scale).toBe(1);
    expect(start.tintOpacity).toBe(0);
    expect(start.bloomY).toBe(1);
    expect(start.lip).toEqual({ active: 1, shiftY: 1 });
    expect(start.items.every((item) => item.opacity === 1 && item.shift === 0)).toBe(true);

    const midFade = pillBloomFrame("closing", 20, metrics);
    expect(midFade.contentOpacity).toBeCloseTo(1 - easeOutQuadTest(0.5), 5);
    expect(pillBloomFrame("closing", 40, metrics).contentOpacity).toBe(0);

    for (let t = 0; t <= 40; t += 1) {
      const frame = pillBloomFrame("closing", t, metrics);
      const shrink = Math.pow(t / 145, 3);
      expect(frame.curLeft).toBeCloseTo(148 * shrink, 5);
      expect(frame.curRight).toBeCloseTo(32 * shrink, 5);
      expect(frame.curBottom).toBeCloseTo(96 * shrink, 5);
      expect(frame.curTop).toBe(0);
      if (frame.contentOpacity > 0) {
        expect(frame.curLeft).toBeLessThanOrEqual(8);
        expect(frame.curRight).toBeLessThanOrEqual(8);
        expect(frame.curBottom).toBeLessThanOrEqual(8);
      }
    }
    expect(pillBloomFrame("closing", 41, metrics).contentOpacity).toBe(0);
    expect(pillBloomFrame("closing", 90, metrics).contentOpacity).toBe(0);

    const seed = pillBloomFrame("closing", 145, metrics);
    expect(seed.curLeft).toBe(148);
    expect(seed.curRight).toBe(32);
    expect(seed.curBottom).toBe(96);
    expect(seed.curTop).toBe(0);
    expect(seed.curRadius).toBe(22);
    expect(seed.yShift).toBe(-4.5);
    expect(seed.scale).toBe(0.975);
    expect(seed.wrapOpacity).toBe(0);
    expect(seed.tintOpacity).toBe(0);
    expect(seed.bloomY).toBe(0);
    expect(seed.lip).toEqual({ active: 0, shiftY: 0 });
    expect(seed.shadow).toContain("rgba(50,44,30,0.050)");
    expect(seed.shadow).toContain("rgba(50,44,30,0.030)");
    expect(pillBloomFrame("closing", 114, metrics).wrapOpacity).toBe(1);
    expect(pillBloomFrame("closing", 115, metrics).wrapOpacity).toBe(1);
    expect(pillBloomFrame("closing", 130, metrics).wrapOpacity).toBeCloseTo(0.5, 5);
    expect(pillBloomFrame("closing", 144, metrics).wrapOpacity).toBeCloseTo(
      1 / 30,
      5
    );
    expect(pillBloomFrame("closing", 145, metrics).wrapOpacity).toBe(0);

    const lipMid = pillBloomFrame("closing", 72.5, metrics);
    expect(lipMid.lip.active).toBeCloseTo(1 - Math.pow(0.5, 3), 5);
    expect(lipMid.lip.shiftY).toBeCloseTo(lipMid.lip.active, 9);
    const sampled = [0, 16, 48, 80, 112, 130, 144, 145];
    for (let i = 1; i < sampled.length; i += 1) {
      expect(pillBloomFrame("closing", sampled[i], metrics).lip.active).toBeLessThan(
        pillBloomFrame("closing", sampled[i - 1], metrics).lip.active
      );
    }
  });

  it("mirrors down and up placements symmetrically on open, close and bottom-up row staggering", () => {
    const down = bloomMetrics({ placement: "down" });
    const up = bloomMetrics({ placement: "up" });
    expect(pillBloomFrame("opening", 0, down).originY).toBe(0);
    expect(pillBloomFrame("opening", 0, up).originY).toBe(112);

    for (const t of [0, 48, 145, 209, 240, 280, 295]) {
      const d = pillBloomFrame("opening", t, down);
      const u = pillBloomFrame("opening", t, up);
      expect(u.curLeft).toBeCloseTo(d.curLeft, 6);
      expect(u.curRight).toBeCloseTo(d.curRight, 6);
      expect(u.curRadius).toBeCloseTo(d.curRadius, 6);
      expect(u.scale).toBeCloseTo(d.scale, 6);
      expect(u.wrapOpacity).toBeCloseTo(d.wrapOpacity, 6);
      expect(u.tintOpacity).toBeCloseTo(d.tintOpacity, 6);
      expect(u.lip).toEqual(d.lip);
      expect(d.curTop).toBe(0);
      expect(u.curBottom).toBe(0);
      expect(u.curTop).toBeCloseTo(d.curBottom, 6);
      expect(u.yShift).toBeCloseTo(-d.yShift, 6);
    }

    for (const t of [0, 20, 60, 100, 120, 144, 145]) {
      const d = pillBloomFrame("closing", t, down);
      const u = pillBloomFrame("closing", t, up);
      expect(u.curLeft).toBeCloseTo(d.curLeft, 6);
      expect(u.curRight).toBeCloseTo(d.curRight, 6);
      expect(u.curRadius).toBeCloseTo(d.curRadius, 6);
      expect(u.scale).toBeCloseTo(d.scale, 6);
      expect(u.wrapOpacity).toBeCloseTo(d.wrapOpacity, 6);
      expect(u.tintOpacity).toBeCloseTo(d.tintOpacity, 6);
      expect(u.lip).toEqual(d.lip);
      expect(d.curTop).toBe(0);
      expect(u.curBottom).toBe(0);
      expect(u.curTop).toBeCloseTo(d.curBottom, 6);
      expect(u.yShift).toBeCloseTo(-d.yShift, 6);
    }

    const downMid = pillBloomFrame("opening", 130, down);
    const upMid = pillBloomFrame("opening", 130, up);
    expect(downMid.items[0].opacity).toBeGreaterThan(0.9);
    expect(downMid.items[3].opacity).toBe(0);
    expect(upMid.items[0].opacity).toBe(0);
    expect(upMid.items[3].opacity).toBeGreaterThan(0.9);
    for (let t = 18; t <= 295; t += 5) {
      const frame = pillBloomFrame("opening", t, up);
      const horiz =
        frame.curLeft <= 8 + 1e-9 && frame.curRight <= 8 + 1e-9;
      frame.items.forEach((item, index) => {
        if (item.opacity > 0) {
          expect(horiz).toBe(true);
          expect(frame.curTop).toBeLessThanOrEqual(up.items[index].top - 2 + 1e-9);
        }
      });
    }
  });

  it("sanitizes NaN, non-finite, negative, tiny and overflow inputs and stays deterministic", () => {
    const broken = {
      cardWidth: Number.NaN,
      cardHeight: Number.NaN,
      anchorWidth: Number.NaN,
      anchorHeight: Number.NaN,
      placement: "down",
      items: [],
    } as PillBloomMetrics;
    const fallback = pillBloomFrame("opening", 0, broken);
    expectFiniteFrame(fallback);
    expect(fallback.curLeft).toBe(148);
    expect(fallback.curRight).toBe(32);
    expect(fallback.curBottom).toBe(96);
    expect(fallback.elapsedMs).toBe(0);

    const negative = {
      cardWidth: -50,
      cardHeight: -10,
      anchorWidth: -1,
      anchorHeight: -2,
      placement: "down",
      items: [{ idx: 0, top: Number.NaN, bottom: Number.POSITIVE_INFINITY }],
    } as unknown as PillBloomMetrics;
    const negativeOpen = pillBloomFrame("opening", -50, negative);
    expectFiniteFrame(negativeOpen);
    expect(negativeOpen.elapsedMs).toBe(0);
    expect(negativeOpen.lip).toEqual(
      pillBloomFrame("opening", 0, bloomMetrics()).lip
    );
    expect(negativeOpen.curLeft).toBe(148);

    const overflowOpen = pillBloomFrame(
      "opening",
      Number.POSITIVE_INFINITY,
      bloomMetrics()
    );
    expectFiniteFrame(overflowOpen);
    expect(overflowOpen.elapsedMs).toBe(295);
    expect(overflowOpen).toEqual(
      pillBloomFrame("opening", 295, bloomMetrics())
    );
    const overflowClose = pillBloomFrame(
      "closing",
      1e12,
      bloomMetrics()
    );
    expectFiniteFrame(overflowClose);
    expect(overflowClose.elapsedMs).toBe(145);
    expect(overflowClose).toEqual(
      pillBloomFrame("closing", 145, bloomMetrics())
    );
    const nanElapsed = pillBloomFrame("opening", Number.NaN, bloomMetrics());
    expectFiniteFrame(nanElapsed);
    expect(nanElapsed.elapsedMs).toBe(0);

    const tiny = bloomMetrics({ cardWidth: 20, cardHeight: 10, anchorWidth: 10, anchorHeight: 8 });
    const tinyOpen = pillBloomFrame("opening", 40, tiny);
    const tinyEnd = pillBloomFrame("opening", 295, tiny);
    expectFiniteFrame(tinyOpen);
    expectFiniteFrame(tinyEnd);
    expect(tinyEnd.curLeft).toBe(0);
    expect(tinyEnd.curRight).toBe(0);
    expect(tinyEnd.curTop).toBe(0);
    expect(tinyEnd.curBottom).toBe(0);
    expect(tinyEnd.curRadius).toBe(8);
    const tinyClose = pillBloomFrame("closing", 0, tiny);
    expectFiniteFrame(tinyClose);
    expect(tinyClose.curLeft).toBeLessThanOrEqual(20);
    expect(tinyClose.curRight).toBeLessThanOrEqual(20);

    const huge = bloomMetrics({
      cardWidth: Number.MAX_VALUE,
      cardHeight: Number.MAX_VALUE,
      anchorWidth: Number.MAX_VALUE,
      anchorHeight: Number.MAX_VALUE,
    });
    expectFiniteFrame(pillBloomFrame("opening", 209, huge));
    expectFiniteFrame(pillBloomFrame("closing", 60, huge));

    const sampleTimes = [0, 17, 42, 96, 145, 209, 260, 295];
    for (const t of sampleTimes) {
      expect(pillBloomFrame("opening", t, bloomMetrics())).toEqual(
        pillBloomFrame("opening", t, bloomMetrics())
      );
    }
    for (const t of [0, 40, 100, 115, 130, 145]) {
      expect(pillBloomFrame("closing", t, bloomMetrics())).toEqual(
        pillBloomFrame("closing", t, bloomMetrics())
      );
    }
  });

  it("skips the pill bloom and fades cleanly in 70ms with a snapped lip under prefers-reduced-motion: reduce", () => {
    const previousMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: noop,
        removeListener: noop,
        addEventListener: noop,
        removeEventListener: noop,
        dispatchEvent: () => false,
      }),
    });

    vi.useFakeTimers();
    try {
      mount([line({ key: 0, no: 1 })]);
      const row = rowOf(0);
      const sells = row.querySelector<HTMLElement>("[data-quote-sells-for]")!;
      const lip = row.querySelector<HTMLElement>('[data-line-detail-lip="sellsFor"]')!;
      expect(row.querySelectorAll("[data-line-detail-dot]")).toHaveLength(0);
      expect(lip.getAttribute("style")).toBeNull();

      act(() => sells.focus());
      const card = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
      expect(card).not.toBeNull();
      expect(row.querySelector('[data-line-detail-bridge]')).toBeNull();
      expect(row.querySelector('[data-line-detail-ring]')).toBeNull();
      expect(row.querySelectorAll("filter")).toHaveLength(0);
      expect(card?.style.transition).toContain("70ms");
      expect(card?.style.opacity).toBe("0");
      expect(lip.style.transform).toBe("translate3d(0px, 1px, 0px)");
      expect(lip.style.backgroundColor).toBe("rgb(255, 255, 255)");
      expect(lip.style.borderColor).toBe("rgba(46, 104, 102, 0.55)");
      expect(lip.style.willChange).toBe("");
      const shell = shellOf(row, "sellsFor")!;
      expect(shell.style.top).toBe("");
      expect(shell.style.boxShadow).toBe("");
      expect(contentOf(card!)?.style.clipPath).toBe("");

      act(() => {
        vi.advanceTimersByTime(20);
      });
      expect(card?.style.opacity).toBe("1");
      expect(row.querySelector('[data-line-detail-bridge]')).toBeNull();
      expect(lip.style.transform).toBe("translate3d(0px, 1px, 0px)");
      expect(lip.style.backgroundColor).toBe("rgb(255, 255, 255)");
      expect(lip.style.borderColor).toBe("rgba(46, 104, 102, 0.55)");

      act(() => {
        sells.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(row.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();
      expect(lip.style.transform).toBe("");
      expect(lip.style.backgroundColor).toBe("");
      expect(lip.style.borderColor).toBe("");
      expect(lip.style.willChange).toBe("");

      act(() => {
        sells.blur();
        sells.focus();
      });
      const reopened = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
      expect(reopened).not.toBeNull();
      expect(reopened?.style.opacity).toBe("0");
      expect(reopened?.style.transition).toContain("70ms");
      expect(lip.style.transform).toBe("translate3d(0px, 1px, 0px)");
      expect(lip.style.backgroundColor).toBe("rgb(255, 255, 255)");
      expect(lip.style.borderColor).toBe("rgba(46, 104, 102, 0.55)");
      act(() => {
        vi.advanceTimersByTime(20);
      });
      expect(reopened?.style.opacity).toBe("1");

      act(() => {
        sells.blur();
      });
      const closing = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
      expect(closing).not.toBeNull();
      expect(closing?.style.opacity).toBe("0");
      expect(
        row.querySelector<HTMLElement>('[data-line-detail-popover="sellsFor"]')?.style
          .pointerEvents
      ).toBe("none");
      expect(lip.style.transform).toBe("");
      expect(lip.style.backgroundColor).toBe("");
      expect(lip.style.borderColor).toBe("");
      expect(lip.style.willChange).toBe("");
      act(() => {
        vi.advanceTimersByTime(69);
      });
      expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(row.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: previousMatchMedia,
      });
    }
  });

  it("cancels pending hover intent timer and resets hover state when disabled mid-delay", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    const card = {
      rows: [{ label: "Unit cost", value: "Rp100.000" }],
    };
    const renderAnchor = (enabled: boolean) => {
      act(() =>
        root.render(
          <LineDetailAnchor
            tone="unitCost"
            enabled={enabled}
            card={card}
            onOpenChange={onOpenChange}
          >
            <input aria-label="Unit cost" />
          </LineDetailAnchor>
        )
      );
    };

    renderAnchor(true);
    const anchor = host.querySelector<HTMLElement>('[data-line-detail-anchor="unitCost"]')!;
    mouseOver(anchor);
    act(() => {
      vi.advanceTimersByTime(30);
    });
    expect(host.querySelector('[data-line-detail-card="unitCost"]')).toBeNull();

    renderAnchor(false);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(host.querySelector('[data-line-detail-card="unitCost"]')).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();

    renderAnchor(true);
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Unit cost"]')!;
    act(() => input.focus());
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(onOpenChange).toHaveBeenCalledWith(true);
    act(() => input.blur());
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(host.querySelector('[data-line-detail-card="unitCost"]')).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("plays the reverse closing transition on a second Sells for tap and reopens cleanly on the next tap", () => {
    vi.useFakeTimers();
    mount([line({ key: 0, no: 1 })]);
    const row = rowOf(0);
    const sells = row.querySelector<HTMLElement>("[data-quote-sells-for]")!;

    act(() => {
      sells.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      sells.click();
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(row.querySelector('[data-line-detail-bridge="sellsFor"]')).toBeNull();
    expect(row.querySelector('[data-line-detail-ring="sellsFor"]')).toBeNull();
    const openShell = shellOf(row, "sellsFor")!;
    expect(openShell.style.boxShadow).toBe("");
    expect(openShell.style.left).toBe("0px");

    act(() => {
      sells.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      sells.click();
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(
      row.querySelector<HTMLElement>('[data-line-detail-popover="sellsFor"]')?.style
        .pointerEvents
    ).toBe("none");

    act(() => {
      vi.advanceTimersByTime(80);
    });
    const closingShell = shellOf(row, "sellsFor")!;
    expect(closingShell).not.toBeNull();
    expect(parseFloat(closingShell.style.left)).toBeGreaterThan(0);
    expect(parseFloat(closingShell.style.bottom)).toBeGreaterThan(0);
    expect(
      row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')?.style
        .willChange
    ).toBe("transform, opacity");
    syncCheck(closingShell, contentOf(row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')!)!);
    const beforeReopen = readVisualEdges(row, "sellsFor");

    act(() => {
      sells.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      sells.click();
    });
    expectVisualContinuous(beforeReopen, readVisualEdges(row, "sellsFor"));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(
      row.querySelector<HTMLElement>('[data-line-detail-popover="sellsFor"]')?.style
        .pointerEvents
    ).toBe("");
    expect(shellOf(row, "sellsFor")?.style.boxShadow).toBe("");
    expect(shellOf(row, "sellsFor")?.style.top).toBe("0px");

    act(() => {
      sells.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      sells.click();
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();
    expect(row.classList.contains("z-20")).toBe(false);
  });

  it("interpolates every edge and opacity continuously from the captured snapshot on open-close and close-open reversals", () => {
    vi.useFakeTimers();
    const card = {
      rows: [
        { label: "Sell unit", value: "Rp120.000" },
        { label: "Total cost", value: "Rp200.000" },
        { label: "Line total", value: "Rp240.000" },
      ],
      footerPill: { label: "Profit", value: "+Rp40.000", tone: "surplus" as const },
    };
    act(() =>
      root.render(
        <LineDetailAnchor tone="sellsFor" enabled touchToggle card={card}>
          <span data-testid="trigger">trigger</span>
        </LineDetailAnchor>
      )
    );
    const trigger = host.querySelector<HTMLElement>('[data-testid="trigger"]')!;
    const toggle = () => {
      act(() => {
        trigger.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
        trigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    };

    toggle();
    act(() => {
      vi.advanceTimersByTime(112);
    });
    const cardEl = host.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')!;
    const shell = shellOf(host, "sellsFor")!;
    const openBottom = parseFloat(shell.style.bottom);
    const openLeft = parseFloat(shell.style.left);
    expect(openBottom).toBeGreaterThan(0);
    expect(openLeft).toBeGreaterThan(0);
    expect(Number(cardEl.style.opacity)).toBeGreaterThan(0.9);
    const beforeClose = readVisualEdges(host, "sellsFor");

    toggle();
    const closingCard = host.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
    expect(closingCard).not.toBeNull();
    expect(
      host.querySelector<HTMLElement>('[data-line-detail-popover="sellsFor"]')?.style
        .pointerEvents
    ).toBe("none");
    const closedShell = shellOf(host, "sellsFor")!;
    expect(Math.abs(parseFloat(closedShell.style.bottom) - openBottom)).toBeLessThan(0.05);
    expect(Number(closingCard?.style.opacity)).toBeGreaterThan(0);
    expectVisualContinuous(beforeClose, readVisualEdges(host, "sellsFor"));

    act(() => {
      vi.advanceTimersByTime(32);
    });
    const midCloseBottom = parseFloat(shellOf(host, "sellsFor")!.style.bottom);
    expect(midCloseBottom).toBeGreaterThan(openBottom);
    const beforeReopen = readVisualEdges(host, "sellsFor");

    toggle();
    const reopenedCard = host.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
    expect(reopenedCard).not.toBeNull();
    const reopenedShell = shellOf(host, "sellsFor")!;
    expect(
      Math.abs(parseFloat(reopenedShell.style.bottom) - midCloseBottom)
    ).toBeLessThan(0.05);
    expectVisualContinuous(beforeReopen, readVisualEdges(host, "sellsFor"));
    expect(
      host.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')?.style
        .willChange
    ).toBe("transform, opacity");

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(host.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(
      host.querySelector<HTMLElement>('[data-line-detail-popover="sellsFor"]')?.style
        .pointerEvents
    ).toBe("");
    expect(shellOf(host, "sellsFor")?.style.boxShadow).toBe("");
    expect(shellOf(host, "sellsFor")?.style.left).toBe("0px");

    toggle();
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(host.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();
  });

  it("updates Dynamic Pill Bloom styles directly through rAF ticks without re-rendering LineDetailAnchor children", () => {
    vi.useFakeTimers();
    let childRenders = 0;
    function Child() {
      childRenders += 1;
      return <input aria-label="Raf child" />;
    }
    const childElement = <Child />;
    const card = {
      rows: [{ label: "Unit cost", value: "Rp100.000" }],
    };
    act(() =>
      root.render(
        <LineDetailAnchor tone="unitCost" enabled card={card}>
          {childElement}
        </LineDetailAnchor>
      )
    );
    expect(childRenders).toBe(1);
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Raf child"]')!;
    const lip = host.querySelector<HTMLElement>('[data-line-detail-lip="unitCost"]')!;
    expect(host.querySelectorAll("[data-line-detail-dot]")).toHaveLength(0);
    act(() => input.focus());
    expect(childRenders).toBe(1);
    const cardEl = host.querySelector<HTMLElement>('[data-line-detail-card="unitCost"]')!;
    const shellEl = shellOf(host, "unitCost")!;
    const contentEl = contentOf(cardEl)!;
    const initialOpacity = cardEl.style.opacity;
    const initialClip = contentEl.style.clipPath;
    expect(Number(initialOpacity)).toBe(0);
    expect(cardEl.style.willChange).toBe("transform, opacity");
    expect(lip.style.willChange).toBe(
      "transform, background-color, border-color"
    );
    expect(lipShiftY(lip)).toBe(0);

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(childRenders).toBe(1);
    const midTransform = cardEl.style.transform;
    const midOpacity = cardEl.style.opacity;
    expect(midOpacity).not.toBe(initialOpacity);
    expect(Number(midOpacity)).toBeCloseTo(16 / 18, 3);
    expect(midTransform).toContain("translate3d(");
    expect(midTransform).toContain("scale(");
    expect(lipShiftY(lip)).toBeCloseTo(0.65, 2);
    expect(lip.style.backgroundColor).toBe("rgb(253, 252, 251)");
    expect(lip.style.borderColor).toContain("rgba(108, 144, 140");
    expect(contentEl.style.clipPath).toContain("inset(");
    expect(contentEl.style.clipPath).not.toBe(initialClip);
    expect(cardEl.style.willChange).toBe("transform, opacity");
    expect(shellEl.style.boxShadow).toMatch(/rgba\(50,\s*44,\s*30/);
    syncCheck(shellEl, contentEl);

    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(childRenders).toBe(1);
    expect(cardEl.style.opacity).not.toBe(midOpacity);
    expect(cardEl.style.transform).not.toBe(midTransform);
    expect(cardEl.style.willChange).toBe("transform, opacity");
    expect(lipShiftY(lip)).toBe(1);
    expect(lip.style.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(lip.style.borderColor).toBe("rgba(46, 104, 102, 0.55)");
    syncCheck(shellEl, contentEl);

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(childRenders).toBe(1);
    expect(cardEl.style.willChange).toBe("");
    expect(lip.style.willChange).toBe("");
    expect(Number(cardEl.style.opacity)).toBe(1);
    expect(cardEl.style.transform).toContain("scale(1");
    expect(shellEl.style.boxShadow).toBe("");
    expect(contentEl.style.clipPath).toMatch(/^inset\(0px( 0px)* round 8px\)$/);
    expect(lipShiftY(lip)).toBe(1);
    syncCheck(shellEl, contentEl);

    act(() => input.blur());
    expect(childRenders).toBe(1);
    const closeStartTransform = cardEl.style.transform;
    expect(cardEl.style.willChange).toBe("transform, opacity");
    expect(lip.style.willChange).toBe(
      "transform, background-color, border-color"
    );
    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(childRenders).toBe(1);
    expect(cardEl.style.transform).not.toBe(closeStartTransform);
    expect(cardEl.style.willChange).toBe("transform, opacity");
    expect(lipShiftY(lip)).toBeCloseTo(0.83, 2);

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(childRenders).toBe(1);
    expect(host.querySelector('[data-line-detail-card="unitCost"]')).toBeNull();
    expect(lip.style.transform).toBe("");
    expect(lip.style.backgroundColor).toBe("");
    expect(lip.style.borderColor).toBe("");
    expect(lip.style.willChange).toBe("");
  });

  it("dissolves content in 40ms on close while rows stay unclipped and the lip retracts across 145ms", () => {
    vi.useFakeTimers();
    mount([line({ key: 0, no: 1 })]);
    const row = rowOf(0);
    const sells = row.querySelector<HTMLElement>("[data-quote-sells-for]")!;
    const lip = row.querySelector<HTMLElement>('[data-line-detail-lip="sellsFor"]')!;
    expect(row.querySelectorAll("[data-line-detail-dot]")).toHaveLength(0);

    act(() => sells.focus());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    const cardEl = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')!;
    const shellEl = shellOf(row, "sellsFor")!;
    const contentEl = contentOf(cardEl)!;
    const rows = cardEl.querySelectorAll<HTMLElement>("[data-cascade-item]");
    expect(rows).toHaveLength(4);
    expect(lipShiftY(lip)).toBe(1);

    act(() => sells.blur());
    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(Number(contentEl.style.opacity)).toBeGreaterThan(0);
    expect(parseFloat(shellEl.style.left)).toBeLessThanOrEqual(8);
    rows.forEach((item) => expect(Number(item.style.opacity)).toBe(1));

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(Number(contentEl.style.opacity)).toBeGreaterThan(0);
    expect(parseFloat(shellEl.style.left)).toBeLessThanOrEqual(8);
    rows.forEach((item) => expect(Number(item.style.opacity)).toBe(1));

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(Number(contentEl.style.opacity)).toBe(0);
    expect(lipShiftY(lip)).toBeCloseTo(0.96, 2);
    expect(lip.style.backgroundColor).toBe("rgb(255, 255, 255)");
    rows.forEach((item) => expect(Number(item.style.opacity)).toBe(1));

    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(lipShiftY(lip)).toBeGreaterThan(0);
    expect(lipShiftY(lip)).toBeLessThan(1);
    expect(lipShiftY(lip)).toBeCloseTo(0.31, 2);
    expect(lip.style.backgroundColor).toBe("rgb(250, 249, 247)");
    expect(parseFloat(shellEl.style.bottom)).toBeGreaterThan(60);

    act(() => {
      vi.advanceTimersByTime(64);
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();
    expect(lip.style.transform).toBe("");
    expect(lip.style.backgroundColor).toBe("");
    expect(lip.style.borderColor).toBe("");
    expect(lip.style.willChange).toBe("");
  });

  it("does not trigger quotation row selection when clicking or modifier-pressing inside an open detail card", () => {
    vi.useFakeTimers();
    const onItemSelect = vi.fn();
    mount([line({ key: 0, no: 1 }), line({ key: 1, no: 2 })], {
      selectedItemKeys: new Set<number>(),
      onItemSelect,
    });
    const row = rowOf(0);
    const sells = row.querySelector<HTMLElement>("[data-quote-sells-for]")!;

    act(() => {
      sells.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      sells.click();
    });
    act(() => {
      vi.advanceTimersByTime(700);
    });
    const card = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')!;
    const detailValue = card.querySelector<HTMLElement>("dd")!;

    const shiftDown = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      shiftKey: true,
    });
    act(() => {
      detailValue.dispatchEvent(shiftDown);
    });
    expect(shiftDown.defaultPrevented).toBe(false);

    act(() => {
      card.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      detailValue.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true })
      );
    });
    expect(onItemSelect).not.toHaveBeenCalled();

    act(() => {
      row.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    expect(onItemSelect).toHaveBeenCalledTimes(1);
  });

  it("elevates only the row with an open popover via z-20 and never adds hover:z-20 or focus-within:z-20", () => {
    mount([
      line({ key: 0, no: 1 }),
      line({
        key: 1,
        no: 2,
        unitPrice: "",
        subItems: [sub({ id: 10, no: 1 })],
      }),
      line({ key: 2, no: 3 }),
    ]);

    for (const key of [0, 1, 2]) {
      const r = rowOf(key);
      expect(r.className).not.toContain("hover:z-20");
      expect(r.className).not.toContain("focus-within:z-20");
      expect(r.classList.contains("z-20")).toBe(false);
    }

    const plainSells = rowOf(0).querySelector<HTMLElement>("[data-quote-sells-for]")!;
    act(() => plainSells.focus());
    expect(rowOf(0).classList.contains("z-20")).toBe(true);
    expect(rowOf(1).classList.contains("z-20")).toBe(false);
    expect(rowOf(2).classList.contains("z-20")).toBe(false);

    act(() => {
      plainSells.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(rowOf(0).classList.contains("z-20")).toBe(false);

    const pkgSells = rowOf(1).querySelector<HTMLElement>('[aria-label^="Sells for line 2:"]')!;
    act(() => pkgSells.focus());
    expect(rowOf(1).classList.contains("z-20")).toBe(true);
    expect(rowOf(0).classList.contains("z-20")).toBe(false);
    expect(rowOf(2).classList.contains("z-20")).toBe(false);
  });

  it("interpolates reversal snapshots with zero jump across the reversal tick for down and up placements", () => {
    for (const placement of ["down", "up"] as const) {
      const metrics = bloomMetrics({ placement });
      const opening = pillBloomFrame("opening", 112, metrics);
      const closingOrigin = captureReversalOrigin(opening);
      const closeStart = pillBloomReversalFrame(
        "closing",
        0,
        100,
        closingOrigin,
        metrics
      );
      expect(closeStart.curLeft).toBeCloseTo(opening.curLeft, 5);
      expect(closeStart.curRight).toBeCloseTo(opening.curRight, 5);
      expect(closeStart.curTop).toBeCloseTo(opening.curTop, 5);
      expect(closeStart.curBottom).toBeCloseTo(opening.curBottom, 5);
      expect(closeStart.curRadius).toBeCloseTo(opening.curRadius, 5);
      expect(closeStart.wrapOpacity).toBeCloseTo(opening.wrapOpacity, 5);
      expect(closeStart.contentOpacity).toBeCloseTo(opening.contentOpacity, 5);
      expect(closeStart.yShift).toBeCloseTo(opening.yShift, 5);
      expect(closeStart.scale).toBeCloseTo(opening.scale, 5);
      expect(closeStart.lip.active).toBeCloseTo(opening.lip.active, 5);
      expect(closeStart.lip.shiftY).toBeCloseTo(opening.lip.shiftY, 5);
      const closeNext = pillBloomReversalFrame(
        "closing",
        1,
        100,
        closingOrigin,
        metrics
      );
      expect(Math.abs(closeNext.curLeft - closeStart.curLeft)).toBeLessThan(1);
      expect(Math.abs(closeNext.curRight - closeStart.curRight)).toBeLessThan(1);
      expect(Math.abs(closeNext.curTop - closeStart.curTop)).toBeLessThan(1);
      expect(Math.abs(closeNext.curBottom - closeStart.curBottom)).toBeLessThan(1);
      expect(
        Math.abs(closeNext.wrapOpacity - closeStart.wrapOpacity)
      ).toBeLessThan(0.05);
      expect(
        Math.abs(closeNext.contentOpacity - closeStart.contentOpacity)
      ).toBeLessThan(0.05);
      expect(Math.abs(closeNext.lip.active - closeStart.lip.active)).toBeLessThan(
        0.05
      );
      expect(Math.abs(closeNext.lip.shiftY - closeStart.lip.shiftY)).toBeLessThan(
        0.05
      );
      const closeEnd = pillBloomReversalFrame(
        "closing",
        100,
        100,
        closingOrigin,
        metrics
      );
      expect(closeEnd.curLeft).toBeCloseTo(148, 5);
      expect(closeEnd.curRight).toBeCloseTo(32, 5);
      expect(closeEnd.wrapOpacity).toBe(0);
      expect(closeEnd.contentOpacity).toBe(0);
      expect(closeEnd.lip.active).toBe(0);
      expect(closeEnd.lip.shiftY).toBe(0);
      if (placement === "up") {
        expect(closeEnd.curTop).toBeCloseTo(96, 5);
        expect(closeEnd.curBottom).toBe(0);
      } else {
        expect(closeEnd.curTop).toBe(0);
        expect(closeEnd.curBottom).toBeCloseTo(96, 5);
      }

      const closing = pillBloomFrame("closing", 48, metrics);
      const reopenOrigin = captureReversalOrigin(closing);
      const reopenStart = pillBloomReversalFrame(
        "opening",
        0,
        200,
        reopenOrigin,
        metrics
      );
      expect(reopenStart.curLeft).toBeCloseTo(closing.curLeft, 5);
      expect(reopenStart.curRight).toBeCloseTo(closing.curRight, 5);
      expect(reopenStart.curTop).toBeCloseTo(closing.curTop, 5);
      expect(reopenStart.curBottom).toBeCloseTo(closing.curBottom, 5);
      expect(reopenStart.curRadius).toBeCloseTo(closing.curRadius, 5);
      expect(reopenStart.wrapOpacity).toBeCloseTo(closing.wrapOpacity, 5);
      expect(reopenStart.contentOpacity).toBeCloseTo(closing.contentOpacity, 5);
      expect(reopenStart.yShift).toBeCloseTo(closing.yShift, 5);
      expect(reopenStart.scale).toBeCloseTo(closing.scale, 5);
      expect(reopenStart.lip.active).toBeCloseTo(closing.lip.active, 5);
      expect(reopenStart.lip.shiftY).toBeCloseTo(closing.lip.shiftY, 5);
      const reopenNext = pillBloomReversalFrame(
        "opening",
        1,
        200,
        reopenOrigin,
        metrics
      );
      expect(Math.abs(reopenNext.curLeft - reopenStart.curLeft)).toBeLessThan(1);
      expect(Math.abs(reopenNext.curRight - reopenStart.curRight)).toBeLessThan(1);
      expect(Math.abs(reopenNext.curTop - reopenStart.curTop)).toBeLessThan(1);
      expect(Math.abs(reopenNext.curBottom - reopenStart.curBottom)).toBeLessThan(1);
      expect(
        Math.abs(reopenNext.wrapOpacity - reopenStart.wrapOpacity)
      ).toBeLessThan(0.05);
      expect(
        Math.abs(reopenNext.contentOpacity - reopenStart.contentOpacity)
      ).toBeLessThan(0.05);
      expect(Math.abs(reopenNext.lip.active - reopenStart.lip.active)).toBeLessThan(
        0.05
      );
      expect(Math.abs(reopenNext.lip.shiftY - reopenStart.lip.shiftY)).toBeLessThan(
        0.05
      );
      const reopenEnd = pillBloomReversalFrame(
        "opening",
        200,
        200,
        reopenOrigin,
        metrics
      );
      expect(reopenEnd.curLeft).toBe(0);
      expect(reopenEnd.curRight).toBe(0);
      expect(reopenEnd.curTop).toBe(0);
      expect(reopenEnd.curBottom).toBe(0);
      expect(reopenEnd.curRadius).toBe(8);
      expect(reopenEnd.wrapOpacity).toBe(1);
      expect(reopenEnd.contentOpacity).toBe(1);
      expect(reopenEnd.yShift).toBe(0);
      expect(reopenEnd.scale).toBe(1);
      expect(reopenEnd.lip.active).toBe(1);
      expect(reopenEnd.lip.shiftY).toBe(1);
      expect(reopenEnd.shadow).toContain("0 2px 8px rgba(50,44,30,0.060)");
    }
  });

  it("keeps every cascade row at zero opacity whenever the shell edges exceed 10px during opening", () => {
    vi.useFakeTimers();
    mount([line({ key: 0, no: 1 })]);
    const row = rowOf(0);
    const sells = row.querySelector<HTMLElement>("[data-quote-sells-for]")!;
    act(() => sells.focus());
    let sawWide = false;
    let sawVisible = false;
    let sawNarrow = false;
    for (let i = 0; i < 30; i += 1) {
      act(() => {
        vi.advanceTimersByTime(16);
      });
      const card = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
      if (card === null) continue;
      const shell = shellOf(row, "sellsFor")!;
      const left = parseFloat(shell.style.left);
      const right = parseFloat(shell.style.right);
      const rows = card.querySelectorAll<HTMLElement>("[data-cascade-item]");
      if (left > 10 || right > 10) {
        sawWide = true;
        rows.forEach((item) => {
          expect(Number(item.style.opacity)).toBe(0);
        });
      }
      const anyVisible = Array.from(rows).some(
        (item) => Number(item.style.opacity) > 0
      );
      if (anyVisible) {
        sawVisible = true;
        expect(left).toBeLessThanOrEqual(8 + 1e-6);
        expect(right).toBeLessThanOrEqual(8 + 1e-6);
      }
      if (left <= 8 && right <= 8) sawNarrow = true;
    }
    expect(sawWide).toBe(true);
    expect(sawNarrow).toBe(true);
    expect(sawVisible).toBe(true);
  });

  it("reverses the lip cleanly to rest with zero shell flash when closing during early bloom", () => {
    vi.useFakeTimers();
    const card = {
      rows: [
        { label: "Sell unit", value: "Rp120.000" },
        { label: "Total cost", value: "Rp200.000" },
        { label: "Line total", value: "Rp240.000" },
      ],
      footerPill: { label: "Profit", value: "+Rp40.000", tone: "surplus" as const },
    };
    act(() =>
      root.render(
        <LineDetailAnchor tone="sellsFor" enabled touchToggle card={card}>
          <span data-testid="early-trigger">trigger</span>
        </LineDetailAnchor>
      )
    );
    const trigger = host.querySelector<HTMLElement>('[data-testid="early-trigger"]')!;
    const toggle = () => {
      act(() => {
        trigger.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
        trigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    };
    toggle();
    act(() => {
      vi.advanceTimersByTime(16);
    });
    const lip = host.querySelector<HTMLElement>('[data-line-detail-lip="sellsFor"]')!;
    const cardEl = host.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')!;
    const shell = shellOf(host, "sellsFor")!;
    expect(host.querySelectorAll("[data-line-detail-dot]")).toHaveLength(0);
    const earlyOpacity = Number(cardEl.style.opacity);
    expect(earlyOpacity).toBeCloseTo(16 / 18, 3);
    expect(lipShiftY(lip)).toBeCloseTo(0.65, 2);
    expect(lip.style.backgroundColor).toBe("rgb(253, 252, 251)");
    expect(lip.style.borderColor).toContain("rgba(108, 144, 140");
    expect(parseFloat(shell.style.left)).toBeGreaterThan(10);
    expect(parseFloat(shell.style.top)).toBe(0);
    host
      .querySelectorAll<HTMLElement>("[data-cascade-item]")
      .forEach((item) => expect(Number(item.style.opacity)).toBe(0));
    const lipBefore = lip.style.transform;
    const lipBackgroundBefore = lip.style.backgroundColor;
    const lipBorderBefore = lip.style.borderColor;
    const beforeClose = readVisualEdges(host, "sellsFor");

    toggle();
    expect(host.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(lip.style.transform).toBe(lipBefore);
    expect(lip.style.backgroundColor).toBe(lipBackgroundBefore);
    expect(lip.style.borderColor).toBe(lipBorderBefore);
    expect(Number(cardEl.style.opacity)).toBeCloseTo(earlyOpacity, 3);
    expectVisualContinuous(beforeClose, readVisualEdges(host, "sellsFor"));
    host
      .querySelectorAll<HTMLElement>("[data-cascade-item]")
      .forEach((item) => expect(Number(item.style.opacity)).toBe(0));

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(host.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    const closeStepOpacity = Number(cardEl.style.opacity);
    expect(closeStepOpacity).toBeLessThan(earlyOpacity);
    expect(closeStepOpacity).toBeGreaterThan(0);
    expect(lipShiftY(lip)).toBeCloseTo(0.6, 2);
    expect(lip.style.transform).not.toBe(lipBefore);
    host
      .querySelectorAll<HTMLElement>("[data-cascade-item]")
      .forEach((item) => expect(Number(item.style.opacity)).toBe(0));

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(host.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(Number(cardEl.style.opacity)).toBeGreaterThan(0);
    expect(Number(cardEl.style.opacity)).toBeLessThan(closeStepOpacity);
    expect(lipShiftY(lip)).toBeCloseTo(0.32, 2);
    host
      .querySelectorAll<HTMLElement>("[data-cascade-item]")
      .forEach((item) => expect(Number(item.style.opacity)).toBe(0));

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(host.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(Number(cardEl.style.opacity)).toBe(0);
    expect(lipShiftY(lip)).toBe(0);
    expect(lip.style.backgroundColor).toBe("rgb(248, 247, 243)");
    expect(lip.style.borderColor).toBe("rgb(220, 218, 209)");

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(host.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();
    expect(lip.style.transform).toBe("");
    expect(lip.style.backgroundColor).toBe("");
    expect(lip.style.borderColor).toBe("");
    expect(lip.style.willChange).toBe("");
  });

  it("invalidates lazy metrics when rerendered with a changed card and row count", () => {
    vi.useFakeTimers();
    const firstCard = {
      rows: [
        { label: "Unit cost", value: "Rp100.000" },
        { label: "Margin (+20%)", value: "+Rp20.000" },
      ],
    };
    const secondCard = {
      rows: [
        ...firstCard.rows,
        { label: "After margin", value: "Rp120.000" },
        { label: "Per unit", value: "Rp120.000" },
      ],
    };
    const renderAnchor = (card: typeof firstCard) => {
      act(() =>
        root.render(
          <LineDetailAnchor tone="unitCost" enabled card={card}>
            <input aria-label="Metrics trigger" />
          </LineDetailAnchor>
        )
      );
    };
    renderAnchor(firstCard);
    const input = host.querySelector<HTMLInputElement>(
      'input[aria-label="Metrics trigger"]'
    )!;
    act(() => input.focus());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    let rows = host.querySelectorAll<HTMLElement>("[data-cascade-item]");
    expect(rows).toHaveLength(2);
    rows.forEach((item) => {
      expect(item.style.opacity).toBe("1");
      expect(item.style.transform).toBe("");
    });
    const cardEl = host.querySelector<HTMLElement>(
      '[data-line-detail-card="unitCost"]'
    )!;
    const contentEl = contentOf(cardEl)!;
    let measurements = 0;
    Object.defineProperty(contentEl, "offsetHeight", {
      configurable: true,
      get: () => {
        measurements += 1;
        return 140;
      },
    });

    renderAnchor(secondCard);
    expect(measurements).toBeGreaterThan(0);
    rows = host.querySelectorAll<HTMLElement>("[data-cascade-item]");
    expect(rows).toHaveLength(4);
    rows.forEach((item) => {
      expect(item.style.opacity).toBe("1");
      expect(item.style.transform).toBe("");
    });
    expect(
      host.querySelector<HTMLElement>('[data-line-detail-card="unitCost"]')?.textContent
    ).toContain("After margin");

    const blurTarget = host.querySelector<HTMLInputElement>(
      'input[aria-label="Metrics trigger"]'
    )!;
    act(() => {
      blurTarget.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    expect(host.querySelector('[data-line-detail-card="unitCost"]')).toBeNull();
  });
});
