import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorItem, EditorSubItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";
import {
  DROPLET_GOO_FILTER_ID,
  LineDetailAnchor,
  dropletFrame,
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
  it("mounts one shared goo SVG filter once at editor root and renders zero popover nodes when idle", () => {
    mount([
      line({ key: 0, no: 1 }),
      line({
        key: 1,
        no: 2,
        unitPrice: "",
        subItems: [sub({ id: 10, no: 1 }), sub({ id: 11, no: 2 })],
      }),
    ]);
    const filters = host.querySelectorAll(`#${DROPLET_GOO_FILTER_ID}`);
    expect(filters).toHaveLength(1);
    expect(filters[0].getAttribute("x")).toBe("-30%");
    expect(filters[0].getAttribute("y")).toBe("-60%");
    expect(filters[0].getAttribute("width")).toBe("160%");
    expect(filters[0].getAttribute("height")).toBe("220%");
    expect(host.querySelectorAll("[data-line-detail-card]")).toHaveLength(0);
    expect(host.querySelectorAll("[data-line-detail-bridge]")).toHaveLength(0);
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

  it("opens after the 120ms hover intent delay and shows exact Unit cost and Discount breakdowns", () => {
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
      vi.advanceTimersByTime(119);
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
    const ring = () => row.querySelector('[data-line-detail-ring="unitCost"]');
    const bridge = () => row.querySelector('[data-line-detail-bridge="unitCost"]');
    const unitPopover = () =>
      row.querySelector<HTMLElement>('[data-line-detail-popover="unitCost"]')!;
    const unitDot = () => row.querySelector<HTMLElement>('[data-line-detail-dot="unitCost"]')!;
    expect(unitPopover().className).toContain("pointer-events-none");

    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(ring()).not.toBeNull();
    expect(bridge()).toBeNull();
    expect(unitPopover().className).toContain("pointer-events-none");
    expect(Number(unitDot().style.opacity)).toBe(0);

    act(() => {
      vi.advanceTimersByTime(140);
    });
    expect(ring()).toBeNull();
    expect(bridge()).not.toBeNull();
    expect(unitPopover().className).toContain("pointer-events-none");

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(bridge()).toBeNull();
    expect(unitPopover().className).not.toContain("pointer-events-none");
    const openCard = row.querySelector<HTMLElement>('[data-line-detail-card="unitCost"]')!;
    expect(openCard.style.transform).toBe("");
    expect(openCard.style.opacity).toBe("");

    mouseOut(unitAnchor);
    act(() => {
      vi.advanceTimersByTime(99);
    });
    expect(row.querySelector('[data-line-detail-card="unitCost"]')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(170);
    });
    expect(bridge()).not.toBeNull();
    expect(ring()).toBeNull();
    expect(unitPopover().className).toContain("pointer-events-none");
    act(() => {
      vi.advanceTimersByTime(105);
    });
    expect(bridge()).toBeNull();
    expect(ring()).not.toBeNull();

    mouseOver(unitAnchor);
    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(bridge()).not.toBeNull();

    mouseOut(unitAnchor);
    act(() => {
      vi.advanceTimersByTime(800);
    });
    expect(row.querySelector('[data-line-detail-card="unitCost"]')).toBeNull();
    expect(bridge()).toBeNull();
    expect(ring()).toBeNull();
    expect(unitDot().style.transform).toBe("");
    expect(unitDot().style.opacity).toBe("");

    const discountAnchor = row.querySelector<HTMLElement>('[data-line-detail-anchor="discount"]')!;
    mouseOver(discountAnchor);
    act(() => {
      vi.advanceTimersByTime(120);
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

    const singleRow = rowOf(1);
    const singleDiscount = singleRow.querySelector<HTMLElement>('[data-line-detail-anchor="discount"]')!;
    mouseOver(singleDiscount);
    act(() => {
      vi.advanceTimersByTime(120);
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
      vi.advanceTimersByTime(280);
    });
    const popover = row.querySelector<HTMLElement>('[data-line-detail-popover="sellsFor"]')!;
    const bridge = row.querySelector<SVGSVGElement>('[data-line-detail-bridge="sellsFor"]')!;
    expect(popover.getAttribute("data-placement")).toBe("up");
    expect(popover.className).toContain("bottom-full");
    expect(popover.className).toContain("mb-2.5");
    expect(bridge.getAttribute("data-placement")).toBe("up");
    expect(bridge.getAttribute("class")).toContain("bottom-[calc(100%-3px)]");
    expect(bridge.getAttribute("width")).toBe("140");
  });

  it("choreographs dot flight, border thickening, whole-edge droplet and card snap as one reversible progress function", () => {
    expect(dropletFrame(0, 140).dot).toBeNull();
    expect(dropletFrame(0, 140).ring).toBeNull();
    expect(dropletFrame(0, 140).bridge).toBeNull();
    expect(dropletFrame(0, 140).card.opacity).toBe(0);

    const flying = dropletFrame(0.12, 140);
    expect(flying.dot!.x).toBeGreaterThan(0);
    expect(flying.dot!.y).toBeLessThan(0);
    expect(flying.dot!.opacity).toBe(1);
    expect(flying.ring).toBeNull();

    const merged = dropletFrame(0.3, 140);
    expect(merged.dot).toEqual({ x: 5, y: -5, scale: 0.6, opacity: 0 });
    expect(merged.ring!.width).toBeCloseTo(2.75, 5);
    expect(merged.ring!.opacity).toBe(1);
    expect(merged.bridge).toBeNull();
    expect(dropletFrame(0.2, 140).ring!.width).toBeLessThan(merged.ring!.width);
    expect(dropletFrame(0.43, 140).ring).toBeNull();

    const pulling = dropletFrame(0.45, 140)!.bridge!;
    expect(pulling.barW).toBeGreaterThan(100);
    expect(pulling.neckR).toBeGreaterThan(0);
    expect(dropletFrame(0.6, 140).bridge!.neckR).toBe(0);
    expect(dropletFrame(0.6, 140).card.opacity).toBe(0);
    expect(dropletFrame(0.8, 140).bridge).toBeNull();

    const snapped = dropletFrame(1, 140).card;
    expect(snapped).toEqual({ opacity: 1, scaleX: 1, scaleY: 1, radius: 8, shift: 0 });

    for (const p of [0.05, 0.2, 0.3, 0.38, 0.5, 0.58, 0.7, 0.9]) {
      expect(dropletFrame(p, 140)).toEqual(dropletFrame(p, 140));
    }
  });

  it("skips the SVG metaball bridge and opens cleanly under prefers-reduced-motion: reduce", () => {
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

      act(() => sells.focus());
      const card = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
      expect(card).not.toBeNull();
      expect(row.querySelector('[data-line-detail-bridge]')).toBeNull();
      expect(card?.style.transition).toContain("80ms");
      expect(card?.style.opacity).toBe("0");

      act(() => {
        vi.advanceTimersByTime(20);
      });
      expect(card?.style.opacity).toBe("1");

      act(() => {
        sells.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(row.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();

      act(() => {
        sells.blur();
        sells.focus();
      });
      expect(
        row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]')?.style.opacity
      ).toBe("0");
      act(() => {
        sells.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        vi.advanceTimersByTime(40);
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
      vi.advanceTimersByTime(60);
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
      vi.advanceTimersByTime(700);
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(row.querySelector('[data-line-detail-bridge="sellsFor"]')).toBeNull();

    act(() => {
      sells.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      sells.click();
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(
      row.querySelector<HTMLElement>('[data-line-detail-popover="sellsFor"]')?.className
    ).toContain("pointer-events-none");

    act(() => {
      vi.advanceTimersByTime(170);
    });
    expect(row.querySelector('[data-line-detail-bridge="sellsFor"]')).not.toBeNull();

    act(() => {
      sells.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      sells.click();
    });
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).not.toBeNull();
    expect(
      row.querySelector<HTMLElement>('[data-line-detail-popover="sellsFor"]')?.className
    ).not.toContain("pointer-events-none");

    act(() => {
      sells.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      sells.click();
    });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(row.querySelector('[data-line-detail-card="sellsFor"]')).toBeNull();
    expect(row.classList.contains("z-20")).toBe(false);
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
