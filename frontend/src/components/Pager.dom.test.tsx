// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pager, pageItems, type PagerProps } from "./Pager";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  // jsdom has no layout, so the Select menu's scrollIntoView does not exist.
  Element.prototype.scrollIntoView = vi.fn();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function props(over: Partial<PagerProps> = {}): PagerProps {
  return {
    page: 2,
    pageSize: 10,
    total: 57,
    noun: { one: "quotation", other: "quotations" },
    onPageChange: vi.fn(),
    onPageSizeChange: vi.fn(),
    ariaLabel: "Archive pages",
    ...over,
  };
}
function render(p: PagerProps) {
  act(() => root.render(<Pager {...p} />));
}
const summary = () =>
  container.querySelector("[data-pager-summary]")?.textContent ?? "";
const nav = () => container.querySelector("nav") as HTMLElement;
const button = (name: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.getAttribute("aria-label") === name
  ) as HTMLButtonElement | undefined;

describe("pageItems", () => {
  it("shows every page when there are few", () => {
    expect(pageItems(1, 1)).toEqual([1]);
    expect(pageItems(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it("collapses the middle with ellipses", () => {
    expect(pageItems(5, 12)).toEqual([1, "gap-start", 4, 5, 6, "gap-end", 12]);
    expect(pageItems(1, 12)).toEqual([1, 2, 3, 4, "gap-end", 12]);
    expect(pageItems(12, 12)).toEqual([1, "gap-start", 9, 10, 11, 12]);
    expect(pageItems(3, 12)).toEqual([1, 2, 3, 4, "gap-end", 12]);
  });
});

describe("Pager", () => {
  it("reports the visible range and total", () => {
    render(props());
    expect(summary()).toBe("Showing 11–20 of 57 quotations");
    expect(nav().getAttribute("aria-label")).toBe("Archive pages");
  });
  it("clips the last page's range and handles singular and empty", () => {
    render(props({ page: 6 }));
    expect(summary()).toBe("Showing 51–57 of 57 quotations");
    render(props({ page: 1, total: 1 }));
    expect(summary()).toBe("Showing 1–1 of 1 quotation");
    render(props({ page: 1, total: 0 }));
    expect(summary()).toBe("No quotations");
  });
  it("marks the current page and navigates", () => {
    const p = props({ page: 3 });
    render(p);
    const current = container.querySelector('[aria-current="page"]');
    expect(current?.textContent).toBe("3");
    act(() => button("Next page")!.click());
    expect(p.onPageChange).toHaveBeenLastCalledWith(4);
    act(() => button("Previous page")!.click());
    expect(p.onPageChange).toHaveBeenLastCalledWith(2);
    act(() => button("Page 6")!.click());
    expect(p.onPageChange).toHaveBeenLastCalledWith(6);
  });
  it("disables Previous on the first and Next on the last page", () => {
    render(props({ page: 1 }));
    expect(button("Previous page")!.disabled).toBe(true);
    expect(button("Next page")!.disabled).toBe(false);
    render(props({ page: 6 }));
    expect(button("Next page")!.disabled).toBe(true);
  });
  it("disables all navigation while busy", () => {
    render(props({ busy: true }));
    for (const b of container.querySelectorAll("nav button")) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
  });
  it("offers the size choices plus a current size that is not listed", () => {
    render(props({ pageSize: 15, total: 40 }));
    const trigger = container.querySelector(
      '[aria-label="Rows per page"]'
    ) as HTMLElement;
    expect(trigger).not.toBeNull();
    act(() => trigger.click());
    const labels = [...document.querySelectorAll('[role="option"]')].map(
      (o) => o.textContent
    );
    expect(labels).toEqual(["10", "15", "25", "50", "100"]);
  });
  it("reports a size change", () => {
    const p = props();
    render(p);
    act(() =>
      (container.querySelector('[aria-label="Rows per page"]') as HTMLElement).click()
    );
    const option = [...document.querySelectorAll('[role="option"]')].find(
      (o) => o.textContent === "50"
    ) as HTMLElement;
    act(() => option.click());
    expect(p.onPageSizeChange).toHaveBeenCalledWith(50);
  });
  it("is reachable by keyboard: every control is a tab stop", () => {
    render(props({ page: 5, total: 120 }));
    for (const b of container.querySelectorAll("nav button")) {
      expect((b as HTMLButtonElement).tabIndex).toBeGreaterThanOrEqual(0);
      expect(b.getAttribute("aria-label") ?? b.textContent).toBeTruthy();
    }
  });
});
