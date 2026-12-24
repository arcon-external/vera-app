// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Select } from "../Select";
import { DateRangeField } from "./DateRangeField";
import { FacetChecklist } from "./FacetChecklist";
import { FilterChips } from "./FilterChips";
import { FilterField, FiltersPopover } from "./FiltersPopover";
import { ListToolbar } from "./ListToolbar";
import { SearchEmptyState } from "./SearchEmptyState";
import { SearchField } from "./SearchField";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

function byLabel<T extends HTMLElement = HTMLButtonElement>(label: string): T {
  const node = document.querySelector<T>(`[aria-label="${label}"]`);
  if (node === null) throw new Error(`nothing labelled ${label}`);
  return node;
}

function click(node: Element) {
  act(() => {
    node.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function textButton(text: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll("button")).find(
    (button) => button.textContent?.trim() === text
  );
  if (found === undefined) throw new Error(`no button reading ${text}`);
  return found;
}

describe("ListToolbar", () => {
  it("puts search first, then filters, then right-aligned actions, chips below", () => {
    const html = renderToStaticMarkup(
      <ListToolbar
        search={<SearchField label="Search quotations" placeholder="x" value="" onChange={() => undefined} />}
        filters={<span data-slot="filters" />}
        actions={<span data-slot="actions" />}
        chips={<span data-slot="chips" />}
        status="57 quotations"
      />
    );
    const order = ["data-search-field", 'data-slot="filters"', 'data-slot="actions"', 'data-slot="chips"'].map(
      (marker) => html.indexOf(marker)
    );
    expect(order.every((position) => position >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('data-list-toolbar=""');
    expect(html).toMatch(/role="status"[^>]*aria-live="polite"[^>]*>57 quotations</);
    expect(html).toContain("ml-auto");
  });
});

describe("FilterChips", () => {
  it("renders nothing without chips", () => {
    expect(renderToStaticMarkup(<FilterChips chips={[]} />)).toBe("");
  });

  it("removes one chip by its own button and offers Clear filters from two", () => {
    const remove = vi.fn();
    const clearAll = vi.fn();
    act(() =>
      root.render(
        <FilterChips
          chips={[
            { key: "a", label: "Category: Fabrication", onRemove: remove },
            { key: "b", label: "Customer: PT. Buyer", onRemove: () => undefined },
          ]}
          onClearAll={clearAll}
        />
      )
    );
    expect(document.querySelector('ul[aria-label="Active filters"]')).not.toBeNull();
    click(byLabel("Remove Category: Fabrication filter"));
    expect(remove).toHaveBeenCalledTimes(1);
    click(textButton("Clear filters"));
    expect(clearAll).toHaveBeenCalledTimes(1);
  });

  it("does not repeat Clear filters beside a single chip", () => {
    const html = renderToStaticMarkup(
      <FilterChips chips={[{ key: "a", label: "Source missing only", onRemove: () => undefined }]} onClearAll={() => undefined} />
    );
    expect(html).not.toContain("Clear filters");
  });
});

describe("FiltersPopover", () => {
  function Harness({ onClear = () => undefined, count = 0 }: { onClear?: () => void; count?: number }) {
    const [value, setValue] = useState("");
    return (
      <>
        <button type="button">outside</button>
        <FiltersPopover id="demo-filters" activeCount={count} onClear={onClear}>
          <FilterField label="Business category">
            <Select
              ariaLabel="Business category"
              value={value}
              options={[
                { value: "", label: "All categories" },
                { value: "FAB", label: "Fabrication" },
              ]}
              onChange={(next) => setValue(String(next))}
            />
          </FilterField>
        </FiltersPopover>
      </>
    );
  }

  it("opens a labelled panel, counts active filters and closes on Esc back to the trigger", () => {
    act(() => root.render(<Harness count={2} />));
    const trigger = byLabel("Filters, 2 active");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-controls")).toBe("demo-filters");
    const panel = document.getElementById("demo-filters")!;
    expect(panel.hidden).toBe(true);
    click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    expect(panel.getAttribute("role")).toBe("dialog");
    expect(panel.textContent).toContain("2 filters active");
    // Focus moves into the panel.
    expect(panel.contains(document.activeElement)).toBe(true);
    act(() => {
      panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it("stays open while a Select inside it is used, and closes on an outside press", () => {
    act(() => root.render(<Harness />));
    click(byLabel("Filters"));
    click(byLabel("Business category"));
    const option = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (node) => node.textContent === "Fabrication"
    )!;
    act(() => {
      option.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    click(option);
    expect(document.getElementById("demo-filters")!.hidden).toBe(false);
    expect(byLabel("Business category").textContent).toContain("Fabrication");
    act(() => {
      textButton("outside").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(document.getElementById("demo-filters")!.hidden).toBe(true);
  });

  it("clears from the footer only when something is active; Done closes", () => {
    const onClear = vi.fn();
    act(() => root.render(<Harness count={0} onClear={onClear} />));
    click(byLabel("Filters"));
    expect(document.getElementById("demo-filters")!.textContent).toContain("No filters active");
    expect(textButton("Clear filters").disabled).toBe(true);
    act(() => root.render(<Harness count={1} onClear={onClear} />));
    click(textButton("Clear filters"));
    expect(onClear).toHaveBeenCalledTimes(1);
    click(textButton("Done"));
    expect(document.getElementById("demo-filters")!.hidden).toBe(true);
  });

  it("can render open for a static snapshot", () => {
    const html = renderToStaticMarkup(
      <FiltersPopover id="p" activeCount={0} onClear={() => undefined} defaultOpen>
        <span>inside</span>
      </FiltersPopover>
    );
    expect(html).toContain('aria-expanded="true"');
    expect(html).not.toMatch(/id="p"[^>]*hidden/);
  });
});

describe("FacetChecklist", () => {
  const options = [
    { value: 1, label: "PT. Infineon Technologies Batam" },
    { value: 2, label: "PT. Datalec Global Solution" },
    { value: 3, label: "PT. Sat Nusapersada Tbk" },
    { value: 4, label: "PT. Panasonic Manufacturing" },
    { value: 5, label: "PT. H-Tech Oilfield Equipment" },
    { value: 6, label: "PT. Bahari Nusantara" },
    { value: 7, label: "PT. Konstruksi Prima" },
  ];

  function Harness() {
    const [selected, setSelected] = useState<number[]>([2]);
    return (
      <FacetChecklist
        label="Customers"
        noun="customers"
        options={options}
        selected={selected}
        optionAriaLabel={(option) => `Customer ${option.label}`}
        onToggle={(value) =>
          setSelected((current) =>
            current.includes(Number(value)) ? current.filter((id) => id !== value) : [...current, Number(value)]
          )
        }
        onClear={() => setSelected([])}
      />
    );
  }

  it("narrows a long list with its own search and keeps the selection", () => {
    act(() => root.render(<Harness />));
    expect(container.textContent).toContain("1 selected");
    const search = byLabel<HTMLInputElement>("Search customers");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "nusa tbk");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const boxes = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
    expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual(["Customer PT. Sat Nusapersada Tbk"]);
    click(boxes[0]);
    expect(container.textContent).toContain("2 selected");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "zzz");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).toContain("No customers match “zzz”.");
    click(textButton("Clear"));
    expect(container.textContent).not.toContain("selected");
  });

  it("shows no search for a short list and an empty note for none", () => {
    const short = renderToStaticMarkup(
      <FacetChecklist label="Customers" noun="customers" options={options.slice(0, 3)} selected={[]} onToggle={() => undefined} />
    );
    expect(short).not.toContain('type="search"');
    const none = renderToStaticMarkup(
      <FacetChecklist label="Customers" noun="customers" options={[]} selected={[]} emptyText="No customer has a purchase order yet." onToggle={() => undefined} />
    );
    expect(none).toContain("No customer has a purchase order yet.");
  });
});

describe("DateRangeField", () => {
  it("names both ends and reports a patch for the end that changed", () => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <DateRangeField label="Received" fromLabel="Received from" toLabel="Received to" from="2026-10-01" to="" onChange={onChange} />
      )
    );
    expect(document.querySelector("fieldset legend")?.textContent).toBe("Received");
    const to = byLabel<HTMLInputElement>("Received to");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(to, "2026-10-31");
      to.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith({ from: "2026-10-01", to: "2026-10-31" });
  });
});

describe("SearchEmptyState", () => {
  it("names the query and offers the way out", () => {
    const clearSearch = vi.fn();
    const clearFilters = vi.fn();
    act(() =>
      root.render(
        <SearchEmptyState noun="purchase orders" query="ACME" onClearSearch={clearSearch} filtersActive onClearFilters={clearFilters} />
      )
    );
    expect(container.textContent).toContain("No purchase orders match “ACME” with these filters.");
    click(textButton("Clear search"));
    click(textButton("Clear filters"));
    expect(clearSearch).toHaveBeenCalledTimes(1);
    expect(clearFilters).toHaveBeenCalledTimes(1);
  });

  it("speaks of filters alone when there is no query", () => {
    const html = renderToStaticMarkup(
      <SearchEmptyState noun="purchase orders" query="" filtersActive onClearFilters={() => undefined} />
    );
    expect(html).toContain("No purchase orders match these filters.");
    expect(html).not.toContain("Clear search");
  });
});
