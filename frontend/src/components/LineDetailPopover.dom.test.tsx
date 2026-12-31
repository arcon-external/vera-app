import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorItem, EditorSubItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";
import {
  LineDetailAnchor,
  dropletFrame,
  dropletMeniscusFillPath,
  dropletMeniscusPath,
  dropletMeniscusTensionPath,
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

describe("LineDetailPopover (#762)", () => {
  it("renders zero goo filter and zero popover nodes when idle", () => {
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
    expect(host.querySelectorAll("[data-line-detail-bridge]")).toHaveLength(0);
    expect(host.querySelectorAll("[data-line-detail-ring]")).toHaveLength(0);
    expect(host.querySelectorAll("[data-line-detail-popover]")).toHaveLength(0);
  });

  it("shows flat minimal dots only when active and never uses gradients or gloss spans", () => {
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

    const activeRow = rowOf(0);
    const unitDot = activeRow.querySelector<HTMLElement>('[data-line-detail-dot="unitCost"]');
    const discountDot = activeRow.querySelector<HTMLElement>('[data-line-detail-dot="discount"]');
    const sellsDot = activeRow.querySelector<HTMLElement>('[data-line-detail-dot="sellsFor"]');
    expect(unitDot).not.toBeNull();
    expect(discountDot).not.toBeNull();
    expect(sellsDot).not.toBeNull();
    expect(unitDot?.className).toContain("bg-accent-600/80");
    expect(discountDot?.className).toContain("bg-ink-400/80");
    expect(sellsDot?.className).toContain("bg-ink-400/70");

    for (const dot of [unitDot, discountDot, sellsDot]) {
      expect(dot?.className).toContain("rounded-full");
      expect(dot?.className).toContain("pointer-events-none");
      expect(dot?.className).not.toContain("gradient");
      expect(dot?.getAttribute("style")).toBeNull();
      expect(dot?.children).toHaveLength(0);
    }

    const disabledRow = rowOf(1);
    expect(disabledRow.querySelector('[data-line-detail-dot="unitCost"]')).toBeNull();
    expect(disabledRow.querySelector('[data-line-detail-dot="discount"]')).toBeNull();
    expect(disabledRow.querySelector('[data-line-detail-dot="sellsFor"]')).not.toBeNull();

    const zeroRow = rowOf(2);
    expect(zeroRow.querySelector('[data-line-detail-dot="unitCost"]')).toBeNull();
    expect(zeroRow.querySelector('[data-line-detail-dot="discount"]')).toBeNull();
    expect(zeroRow.querySelector('[data-line-detail-dot="sellsFor"]')).not.toBeNull();
  });

  it("keeps the sells-for box and dot strictly neutral across surplus, loss and break-even rows", () => {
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
      const dot = row.querySelector<HTMLElement>('[data-line-detail-dot="sellsFor"]');
      expect(box).not.toBeNull();
      expect(box?.className).toContain("border-dashed");
      expect(box?.className).toContain("border-ink-300/80");
      expect(box?.className).toContain("bg-paper/45");
      expect(box?.className).not.toMatch(/danger|success/);
      expect(dot?.className).toContain("bg-ink-400/70");
      expect(dot?.className).not.toMatch(/danger|success/);
    }
  });

  it("opens after the 55ms hover intent delay with snappy timings and shows exact Unit cost and Discount breakdowns", () => {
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
    const ring = () => row.querySelector<HTMLElement>('[data-line-detail-ring="unitCost"]');
    const bridge = () => row.querySelector<SVGSVGElement>('[data-line-detail-bridge="unitCost"]');
    const unitPopover = () =>
      row.querySelector<HTMLElement>('[data-line-detail-popover="unitCost"]')!;
    const unitDot = () => row.querySelector<HTMLElement>('[data-line-detail-dot="unitCost"]')!;
    expect(unitPopover().style.pointerEvents).toBe("none");
    expect(ring()?.style.display).toBe("none");
    expect(ring()?.getAttribute("data-active")).toBe("false");
    expect(bridge()?.style.display).toBe("none");
    expect(bridge()?.getAttribute("data-active")).toBe("false");
    expect(bridge()?.getAttribute("height")).toBe("16");
    expect(bridge()?.getAttribute("class")).toContain("left-1/2");
    expect(bridge()?.getAttribute("class")).toContain("-translate-x-1/2");
    expect(bridge()?.querySelector("filter")).toBeNull();
    expect(bridge()?.getAttribute("filter")).toBeNull();
    expect(Number(unitCard?.style.opacity)).toBe(0);
    expect(unitCard?.style.willChange).toBe("transform, opacity");
    expect(unitDot().style.willChange).toBe("transform, opacity");

    act(() => {
      vi.advanceTimersByTime(40);
    });
    expect(ring()?.getAttribute("data-active")).toBe("true");
    expect(ring()?.style.display).toBe("");
    expect(ring()?.style.boxShadow).toMatch(/2e6866|46,\s*104,\s*102/);
    expect(unitDot().style.transform).toContain("rotate(-45deg)");
    expect(unitDot().style.opacity).toBe("1");
    expect(unitPopover().style.pointerEvents).toBe("none");

    act(() => {
      vi.advanceTimersByTime(70);
    });
    const activeBridge = bridge()!;
    expect(activeBridge).not.toBeNull();
    expect(activeBridge.getAttribute("data-active")).toBe("true");
    expect(activeBridge.style.display).toBe("");
    const bridgePaths = activeBridge.querySelectorAll("path");
    expect(bridgePaths).toHaveLength(5);
    expect(activeBridge.querySelectorAll("circle")).toHaveLength(0);
    expect(bridgePaths[0].getAttribute("fill")).toBe("#ffffff");
    expect(bridgePaths[0].getAttribute("d")).toContain("C");
    expect(bridgePaths[0].getAttribute("d")).toContain("Z");
    expect(bridgePaths[1].getAttribute("stroke")).toBe("#d7d5cc");
    expect(bridgePaths[1].getAttribute("stroke-width")).toBe("1");
    expect(bridgePaths[1].getAttribute("d")).toContain("C");
    expect(bridgePaths[1].getAttribute("d")).not.toContain("Z");
    expect(bridgePaths[1].getAttribute("d")).not.toContain("L");
    expect(bridgePaths[1].getAttribute("d")?.match(/M /g)).toHaveLength(2);
    expect(bridgePaths[2].getAttribute("fill")).toBe("#2e6866");
    expect(bridgePaths[2].getAttribute("stroke")).toBe("none");
    expect(Number(bridgePaths[2].getAttribute("fill-opacity"))).toBeGreaterThanOrEqual(0.08);
    expect(Number(bridgePaths[2].getAttribute("fill-opacity"))).toBeLessThanOrEqual(0.14);
    expect(bridgePaths[3].style.display).toBe("none");
    expect(bridgePaths[4].style.display).toBe("none");
    expect(activeBridge.querySelector("[filter]")).toBeNull();
    expect(activeBridge.querySelector("feGaussianBlur")).toBeNull();
    expect(Number(unitCard?.style.opacity)).toBeGreaterThan(0);
    expect(unitPopover().style.pointerEvents).toBe("none");

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(unitPopover().style.pointerEvents).toBe("");
    expect(Number(unitCard?.style.opacity)).toBe(1);
    expect(ring()?.getAttribute("data-active")).toBe("false");
    expect(bridge()?.getAttribute("data-active")).toBe("false");

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(ring()).toBeNull();
    expect(bridge()).toBeNull();
    expect(unitPopover().style.pointerEvents).toBe("");
    expect(unitCard?.style.willChange).toBe("");
    expect(unitDot().style.willChange).toBe("");
    const openCard = row.querySelector<HTMLElement>('[data-line-detail-card="unitCost"]')!;
    expect(Number(openCard.style.opacity)).toBe(1);
    expect(openCard.style.transform).toContain("scale(1");

    mouseOut(unitAnchor);
    act(() => {
      vi.advanceTimersByTime(64);
    });
    expect(row.querySelector('[data-line-detail-card="unitCost"]')).not.toBeNull();
    expect(bridge()).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(bridge()).not.toBeNull();
    expect(bridge()?.style.display).toBe("none");
    expect(ring()?.style.display).toBe("none");
    expect(unitPopover().style.pointerEvents).toBe("none");
    expect(unitCard?.style.willChange).toBe("transform, opacity");

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(bridge()?.getAttribute("data-active")).toBe("true");
    expect(ring()?.getAttribute("data-active")).toBe("true");
    expect(unitPopover().style.pointerEvents).toBe("none");
    expect(Number(unitCard?.style.opacity)).toBeGreaterThan(0);
    expect(Number(unitCard?.style.opacity)).toBeLessThan(1);

    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(row.querySelector('[data-line-detail-card="unitCost"]')).not.toBeNull();
    expect(bridge()?.getAttribute("data-active")).toBe("false");
    expect(ring()?.getAttribute("data-active")).toBe("false");
    expect(unitDot().style.opacity).toBe("1");
    expect(unitDot().style.transform).toContain("translate(");

    act(() => {
      vi.advanceTimersByTime(40);
    });
    expect(row.querySelector('[data-line-detail-card="unitCost"]')).toBeNull();
    expect(bridge()).toBeNull();
    expect(ring()).toBeNull();
    expect(unitDot().style.transform).toBe("");
    expect(unitDot().style.opacity).toBe("");
    expect(unitDot().style.willChange).toBe("");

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

    act(() => sells.focus());
    act(() => {
      vi.advanceTimersByTime(100);
    });
    const popover = row.querySelector<HTMLElement>('[data-line-detail-popover="sellsFor"]')!;
    const bridge = row.querySelector<SVGSVGElement>('[data-line-detail-bridge="sellsFor"]')!;
    const card = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')!;
    expect(popover.getAttribute("data-placement")).toBe("up");
    expect(popover.className).toContain("bottom-full");
    expect(popover.className).toContain("mb-2.5");
    expect(bridge.getAttribute("data-placement")).toBe("up");
    expect(bridge.getAttribute("class")).toContain("bottom-full");
    expect(bridge.getAttribute("class")).toContain("left-1/2");
    expect(bridge.getAttribute("class")).toContain("-translate-x-1/2");
    expect(bridge.getAttribute("width")).toBe("72");
    expect(bridge.getAttribute("height")).toBe("16");
    expect(bridge.getAttribute("viewBox")).toBe("0 0 72 16");
    expect(bridge.getAttribute("data-active")).toBe("true");
    expect(bridge.style.display).toBe("");
    expect(card.style.transformOrigin).toBe("calc(100% - 70px) 100%");
    const path = bridge.querySelector("path");
    expect(path?.getAttribute("d")).toContain("C");
    expect(bridge.querySelector("[filter]")).toBeNull();
  });

  it("choreographs four physical beats: dot dart, ring pulse, vector meniscus snap and non-warping card spring", () => {
    const zero = dropletFrame(0, 140);
    expect(zero.dot).toBeNull();
    expect(zero.ring).toBeNull();
    expect(zero.bridge).toBeNull();
    expect(zero.card).toEqual({
      opacity: 0,
      scaleX: 0.9,
      scaleY: 0.84,
      radius: 15,
      shift: 7,
    });
    expect(zero.content).toEqual({ opacity: 0, shift: 3 });

    const dart = dropletFrame(0.12, 140);
    expect(dart.dot!.x).toBeGreaterThan(0);
    expect(dart.dot!.y).toBeLessThan(0);
    expect(dart.dot!.opacity).toBe(1);
    expect(dart.dot!.rotation).toBe(-45);
    expect(dart.dot!.scaleX).toBeGreaterThan(1.2);
    expect(dart.dot!.scaleX).toBeLessThanOrEqual(1.55);
    expect(dart.dot!.scaleY).toBeLessThan(0.9);
    expect(dart.dot!.scaleY).toBeGreaterThanOrEqual(0.72);
    expect(dropletFrame(0.05, 140).dot!.x).toBeLessThan(dart.dot!.x);
    const merging = dropletFrame(0.18, 140);
    expect(merging.dot!.opacity).toBeGreaterThan(0);
    expect(merging.dot!.opacity).toBeLessThan(1);
    const merged = dropletFrame(0.22, 140);
    expect(merged.dot!.x).toBeCloseTo(4.5, 5);
    expect(merged.dot!.y).toBeCloseTo(-4.5, 5);
    expect(merged.dot!.opacity).toBe(0);

    expect(dropletFrame(0.12, 140).ring).toBeNull();
    const rising = dropletFrame(0.18, 140);
    expect(rising.ring!.width).toBeGreaterThan(1);
    expect(rising.ring!.width).toBeLessThan(2.4);
    const ringPeak = dropletFrame(0.24, 140);
    expect(ringPeak.ring!.width).toBeCloseTo(2.4, 5);
    expect(ringPeak.ring!.opacity).toBe(1);
    expect(dropletFrame(0.26, 140).ring!.width).toBeCloseTo(2.4, 5);
    const rebound = dropletFrame(0.36, 140);
    expect(rebound.ring!.width).toBeGreaterThan(1);
    expect(rebound.ring!.width).toBeLessThan(2.4);
    expect(dropletFrame(0.44, 140).ring).toBeNull();

    expect(dropletFrame(0.24, 140).bridge).toBeNull();
    const domeEarly = dropletFrame(0.25, 140).bridge!;
    expect(domeEarly.mode).toBe("dome");
    expect(domeEarly.spanY).toBeGreaterThan(0);
    expect(domeEarly.spanY).toBeLessThan(0.05);
    expect(domeEarly.baseHalfW).toBeGreaterThan(0);
    expect(domeEarly.baseHalfW).toBeLessThan(0.2);
    expect(domeEarly.lipHalfW).toBe(0);
    expect(domeEarly.tensionOpacity).toBeGreaterThanOrEqual(0.08);
    expect(domeEarly.tensionOpacity).toBeLessThanOrEqual(0.14);
    const domeMid = dropletFrame(0.3, 140).bridge!;
    expect(domeMid.mode).toBe("dome");
    expect(domeMid.spanY).toBeGreaterThan(domeEarly.spanY);
    expect(domeMid.spanY).toBeLessThan(10);
    expect(domeMid.waistHalfW).toBeGreaterThan(0.8);
    expect(domeMid.waistHalfW).toBeLessThan(11);
    expect(domeMid.baseHalfW).toBeGreaterThan(domeMid.waistHalfW);
    expect(domeMid.tensionOpacity).toBeGreaterThanOrEqual(0.08);
    expect(domeMid.tensionOpacity).toBeLessThanOrEqual(0.14);
    const neckEarly = dropletFrame(0.4, 140).bridge!;
    expect(neckEarly.mode).toBe("neck");
    expect(neckEarly.spanY).toBeCloseTo(10 - dropletFrame(0.4, 140).card.shift, 5);
    expect(neckEarly.spanY).toBeGreaterThan(domeMid.spanY);
    expect(neckEarly.waistHalfW).toBeGreaterThan(0.8);
    expect(neckEarly.waistHalfW).toBeLessThan(11);
    expect(neckEarly.baseHalfW).toBeGreaterThan(neckEarly.waistHalfW);
    expect(neckEarly.lipHalfW).toBeGreaterThan(0);
    expect(neckEarly.tensionOpacity).toBeGreaterThanOrEqual(0.08);
    expect(neckEarly.tensionOpacity).toBeLessThanOrEqual(0.14);
    const neckLate = dropletFrame(0.5, 140).bridge!;
    expect(neckLate.mode).toBe("neck");
    expect(neckLate.spanY).toBeCloseTo(10 - dropletFrame(0.5, 140).card.shift, 5);
    expect(neckLate.spanY).toBeGreaterThan(neckEarly.spanY);
    expect(neckLate.waistHalfW).toBeLessThan(neckEarly.waistHalfW);
    expect(neckLate.baseHalfW).toBeGreaterThan(neckLate.waistHalfW);
    expect(neckLate.tensionOpacity).toBeGreaterThanOrEqual(0.08);
    expect(neckLate.tensionOpacity).toBeLessThanOrEqual(0.14);
    const neckPinch = dropletFrame(0.559, 140).bridge!;
    expect(neckPinch.mode).toBe("neck");
    expect(neckPinch.tensionOpacity).toBeGreaterThanOrEqual(neckLate.tensionOpacity);
    expect(neckPinch.tensionOpacity).toBeLessThanOrEqual(0.14);
    const snapStart = dropletFrame(0.56, 140).bridge!;
    expect(snapStart.mode).toBe("snap");
    expect(snapStart.recoil).toBe(1);
    expect(snapStart.spanY).toBeCloseTo(10, 5);
    const snapMid = dropletFrame(0.6, 140).bridge!;
    expect(snapMid.mode).toBe("snap");
    expect(snapMid.recoil).toBeGreaterThan(0);
    expect(snapMid.recoil).toBeLessThan(1);
    expect(dropletFrame(0.64, 140).bridge).toBeNull();

    expect(dropletFrame(0.34, 140).card.opacity).toBe(0);
    const emerging = dropletFrame(0.4, 140).card;
    expect(emerging.opacity).toBeGreaterThan(0);
    expect(emerging.scaleX).toBeGreaterThanOrEqual(0.9);
    expect(emerging.scaleY).toBeGreaterThanOrEqual(0.84);
    expect(emerging.radius).toBeLessThan(15);
    expect(emerging.radius).toBeGreaterThan(8);
    expect(emerging.shift).toBeGreaterThan(0);
    expect(emerging.shift).toBeLessThan(7);
    expect(dropletFrame(0.44, 140).card.opacity).toBeGreaterThan(0.7);
    expect(dropletFrame(0.48, 140).card.opacity).toBe(1);
    expect(dropletFrame(0.52, 140).card.opacity).toBe(1);
    expect(dropletFrame(1, 140).card).toEqual({
      opacity: 1,
      scaleX: 1,
      scaleY: 1,
      radius: 8,
      shift: 0,
    });

    expect(dropletFrame(0.42, 140).content.opacity).toBe(0);
    expect(dropletFrame(0.42, 140).content.shift).toBe(3);
    const contentMid = dropletFrame(0.56, 140).content;
    expect(contentMid.opacity).toBeGreaterThan(0);
    expect(contentMid.opacity).toBeLessThan(1);
    expect(contentMid.shift).toBeGreaterThan(0);
    expect(contentMid.shift).toBeLessThan(3);
    expect(dropletFrame(0.7, 140).content.opacity).toBe(1);
    expect(dropletFrame(0.5, 140).content.opacity).toBeLessThan(
      dropletFrame(0.5, 140).card.opacity
    );
    expect(dropletFrame(1, 140).content).toEqual({ opacity: 1, shift: 0 });

    let maxScaleX = 0;
    let maxScaleY = 0;
    for (let i = 0; i <= 200; i += 1) {
      const p = 0.34 + (0.66 * i) / 200;
      const frame = dropletFrame(p, 140);
      expect(frame.card.scaleX).toBeGreaterThanOrEqual(0.9);
      expect(frame.card.scaleY).toBeGreaterThanOrEqual(0.84);
      if (frame.card.scaleX > maxScaleX) maxScaleX = frame.card.scaleX;
      if (frame.card.scaleY > maxScaleY) maxScaleY = frame.card.scaleY;
    }
    expect(maxScaleX).toBeGreaterThan(1);
    expect(maxScaleX).toBeLessThan(1.01);
    expect(maxScaleY).toBeGreaterThan(1);
    expect(maxScaleY).toBeLessThan(1.01);
    expect(Math.abs(dropletFrame(0.95, 140).card.scaleX - 1)).toBeLessThan(0.001);
    expect(Number.isFinite(dropletFrame(0.5, 0).card.scaleX)).toBe(true);

    for (const p of [0.05, 0.2, 0.3, 0.38, 0.5, 0.58, 0.7, 0.9]) {
      expect(dropletFrame(p, 140)).toEqual(dropletFrame(p, 140));
    }
  });

  it("builds crisp open-sided vector meniscus paths for down and up placements and edge-anchored snap dimples", () => {
    const dome = dropletFrame(0.3, 140).bridge!;
    expect(dome.mode).toBe("dome");
    const domeDown = dropletMeniscusPath(dome, 60, "down");
    expect(domeDown.startsWith("M ")).toBe(true);
    expect(domeDown).toContain(" C ");
    expect(domeDown).not.toContain(" L ");
    expect(domeDown).not.toContain("Z");
    expect(domeDown.match(/M /g)).toHaveLength(2);
    expect(domeDown.match(/ C /g)).toHaveLength(4);

    const neck = dropletFrame(0.4, 140).bridge!;
    const down = dropletMeniscusPath(neck, 60, "down");
    const up = dropletMeniscusPath(neck, 60, "up");
    expect(down.startsWith("M ")).toBe(true);
    expect(down).toContain(" C ");
    expect(down).not.toContain(" L ");
    expect(down).not.toContain("Z");
    expect(down.match(/M /g)).toHaveLength(2);
    expect(down.match(/ C /g)).toHaveLength(4);
    expect(up.startsWith("M ")).toBe(true);
    expect(up).toContain(" C ");
    expect(up).not.toContain(" L ");
    expect(up).not.toContain("Z");
    expect(up).not.toBe(down);
    expect(down).toContain("0.00");
    expect(up).toContain("16.00");
    expect(dropletMeniscusPath(neck, 60, "down")).toBe(down);

    const fillDown = dropletMeniscusFillPath(neck, 60, "down");
    const fillUp = dropletMeniscusFillPath(neck, 60, "up");
    expect(fillDown).toContain("Z");
    expect(fillDown).toContain("-1.00");
    expect(fillDown).toContain((neck.spanY + 1).toFixed(2));
    expect(fillUp).toContain("Z");
    expect(fillUp).toContain("17.00");
    expect(fillUp).toContain((16 - neck.spanY - 1).toFixed(2));

    const tensionDown = dropletMeniscusTensionPath(neck, 60, "down");
    expect(tensionDown).toContain("Z");
    expect(tensionDown).not.toContain("-1.00");
    expect(tensionDown).not.toContain((neck.spanY + 1).toFixed(2));
    expect(dropletMeniscusTensionPath({ ...neck, mode: "snap" }, 60, "down")).toBe("");

    const domeFill = dropletMeniscusFillPath(dome, 60, "down");
    expect(domeFill).toContain("Z");
    expect(domeFill).toContain("-1.00");

    const snap = dropletFrame(0.6, 140).bridge!;
    expect(snap.mode).toBe("snap");
    const snapDown = dropletMeniscusPath(snap, 60, "down");
    const snapUp = dropletMeniscusPath(snap, 60, "up");
    expect(snapDown).toContain(" C ");
    expect(snapDown).not.toContain(" a ");
    expect(snapDown).not.toContain("Z");
    expect(snapDown.match(/M /g)).toHaveLength(2);
    expect(snapUp).toContain(" C ");
    expect(snapUp).not.toContain("Z");
    expect(snapDown).not.toBe(snapUp);
    expect(snapDown).toContain("0.00");
    expect(snapDown).toContain("10.00");
    expect(snapUp).toContain("16.00");
    expect(snapUp).toContain("6.00");
    expect(dropletMeniscusPath({ ...snap, recoil: 0 }, 60, "down")).toBe("");
  });

  it("skips the vector bridge and dot flight and fades cleanly in 70ms under prefers-reduced-motion: reduce", () => {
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
      const dot = row.querySelector<HTMLElement>('[data-line-detail-dot="sellsFor"]')!;

      act(() => sells.focus());
      const card = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
      expect(card).not.toBeNull();
      expect(row.querySelector('[data-line-detail-bridge]')).toBeNull();
      expect(row.querySelector('[data-line-detail-ring]')).toBeNull();
      expect(card?.style.transition).toContain("70ms");
      expect(card?.style.opacity).toBe("0");
      expect(dot.style.transform).toBe("");
      expect(dot.style.opacity).toBe("");

      act(() => {
        vi.advanceTimersByTime(20);
      });
      expect(card?.style.opacity).toBe("1");
      expect(row.querySelector('[data-line-detail-bridge]')).toBeNull();

      act(() => {
        sells.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(row.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();

      act(() => {
        sells.blur();
        sells.focus();
      });
      const reopened = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
      expect(reopened).not.toBeNull();
      expect(reopened?.style.opacity).toBe("0");
      expect(reopened?.style.transition).toContain("70ms");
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

  it("plays the reverse closing transition on a second Sells for tap after rAF ticks advance", () => {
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
    const reversingBridge = row.querySelector<SVGSVGElement>(
      '[data-line-detail-bridge="sellsFor"]'
    );
    expect(reversingBridge).not.toBeNull();
    expect(reversingBridge?.getAttribute("data-active")).toBe("true");

    act(() => {
      sells.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      sells.click();
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(
      row.querySelector<HTMLElement>('[data-line-detail-popover="sellsFor"]')?.style
        .pointerEvents
    ).toBe("");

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

  it("updates animation styles directly through rAF ticks without re-rendering LineDetailAnchor children", () => {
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
    const dot = host.querySelector<HTMLElement>('[data-line-detail-dot="unitCost"]')!;
    act(() => input.focus());
    expect(childRenders).toBe(1);
    const cardEl = host.querySelector<HTMLElement>('[data-line-detail-card="unitCost"]')!;
    const contentEl = cardEl.firstElementChild as HTMLElement;
    const initialOpacity = cardEl.style.opacity;

    act(() => {
      vi.advanceTimersByTime(96);
    });
    expect(childRenders).toBe(1);
    const midTransform = cardEl.style.transform;
    const midOpacity = cardEl.style.opacity;
    expect(midOpacity).not.toBe(initialOpacity);
    expect(midTransform).toContain("scale(");
    expect(dot.style.transform).toContain("translate(");
    expect(contentEl.style.transform).toContain("translateY(");
    expect(cardEl.style.willChange).toBe("transform, opacity");
    expect(contentEl.style.willChange).toBe("transform, opacity");

    act(() => {
      vi.advanceTimersByTime(64);
    });
    expect(childRenders).toBe(1);
    expect(cardEl.style.opacity).not.toBe(midOpacity);
    expect(cardEl.style.transform).not.toBe(midTransform);

    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(childRenders).toBe(1);
    expect(cardEl.style.willChange).toBe("");
    expect(dot.style.willChange).toBe("");
    expect(contentEl.style.willChange).toBe("");
    expect(Number(cardEl.style.opacity)).toBe(1);
    expect(cardEl.style.transform).toContain("scale(1");

    act(() => input.blur());
    expect(childRenders).toBe(1);
    const closeStartTransform = cardEl.style.transform;
    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(childRenders).toBe(1);
    expect(cardEl.style.transform).not.toBe(closeStartTransform);
    expect(cardEl.style.willChange).toBe("transform, opacity");

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(childRenders).toBe(1);
    expect(host.querySelector('[data-line-detail-card="unitCost"]')).toBeNull();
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
});
