// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchField, type SearchFieldProps } from "./SearchField";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Controlled(props: Partial<SearchFieldProps> & { initial?: string }) {
  const [value, setValue] = useState(props.initial ?? "");
  return (
    <SearchField
      label="Search quotations"
      placeholder="Search number, customer, subject"
      {...props}
      value={value}
      onChange={(next) => {
        setValue(next);
        props.onChange?.(next);
      }}
    />
  );
}

function input(): HTMLInputElement {
  const node = container.querySelector<HTMLInputElement>('input[type="search"]');
  if (node === null) throw new Error("no search input");
  return node;
}

function type(value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function key(target: Element, name: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe("SearchField", () => {
  it("names the input for assistive tech and hides the label by default", () => {
    const html = renderToStaticMarkup(
      <SearchField label="Search quotations" placeholder="Search number" value="" onChange={() => undefined} />
    );
    expect(html).toContain('aria-label="Search quotations"');
    expect(html).toContain('placeholder="Search number"');
    expect(html).toMatch(/<label[^>]*class="sr-only"[^>]*>Search quotations<\/label>/);
    expect(html).toContain('data-search-size="list"');
  });

  it("shows a visible label when a form needs one", () => {
    const html = renderToStaticMarkup(
      <SearchField label="Search quotations" showLabel placeholder="x" value="" onChange={() => undefined} />
    );
    expect(html).not.toContain('class="sr-only"');
    expect(html).toMatch(/<label[^>]*class="text-small font-medium text-ink-700"[^>]*>Search quotations<\/label>/);
  });

  it("offers Clear only with text; Clear empties and keeps focus in the field", () => {
    act(() => root.render(<Controlled />));
    expect(container.querySelector('button[aria-label="Clear search"]')).toBeNull();
    type("tower");
    const clear = container.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]');
    expect(clear).not.toBeNull();
    act(() => clear!.click());
    expect(input().value).toBe("");
    expect(document.activeElement).toBe(input());
    expect(container.querySelector('button[aria-label="Clear search"]')).toBeNull();
  });

  it("Esc clears a non-empty field and stops there; an empty field lets Esc through", () => {
    // The app's global handler and dialogs listen above the React root.
    const outer = vi.fn();
    document.body.addEventListener("keydown", outer);
    const onClear = vi.fn();
    act(() => root.render(<Controlled initial="pump" onClear={onClear} />));
    const first = key(input(), "Escape");
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(first.defaultPrevented).toBe(true);
    expect(outer).not.toHaveBeenCalled();

    // The field is empty now: Esc belongs to whoever is outside (a dialog).
    expect(input().value).toBe("");
    key(input(), "Escape");
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(outer).toHaveBeenCalledTimes(1);
    document.body.removeEventListener("keydown", outer);
  });

  it("Enter submits now instead of waiting for the debounce", () => {
    const onSubmit = vi.fn();
    act(() => root.render(<Controlled initial="pump" onSubmit={onSubmit} />));
    const event = key(input(), "Enter");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("swaps the magnifier for a spinner while a search is in flight", () => {
    const idle = renderToStaticMarkup(
      <SearchField label="Search" placeholder="x" value="a" onChange={() => undefined} />
    );
    expect(idle).toContain("data-search-icon");
    expect(idle).not.toContain("data-search-spinner");
    const busy = renderToStaticMarkup(
      <SearchField label="Search" placeholder="x" value="a" busy onChange={() => undefined} />
    );
    expect(busy).toContain("data-search-spinner");
    expect(busy).not.toContain("data-search-icon");
    expect(busy).toContain('aria-busy="true"');
  });

  it("has a 40px list size and a 36px picker size", () => {
    const list = renderToStaticMarkup(
      <SearchField label="Search" placeholder="x" value="" onChange={() => undefined} />
    );
    const picker = renderToStaticMarkup(
      <SearchField label="Search" size="picker" placeholder="x" value="" onChange={() => undefined} />
    );
    expect(list).toContain('class="h-10 ');
    expect(picker).toContain('class="h-9 ');
    expect(picker).toContain('data-search-size="picker"');
  });

  it("shows the focus-search key only while empty", () => {
    const empty = renderToStaticMarkup(
      <SearchField label="Search" placeholder="x" value="" shortcutHint="/" onChange={() => undefined} />
    );
    expect(empty).toContain("<kbd");
    expect(empty).toContain(">/</kbd>");
    const typed = renderToStaticMarkup(
      <SearchField label="Search" placeholder="x" value="a" shortcutHint="/" onChange={() => undefined} />
    );
    expect(typed).not.toContain("<kbd");
  });

  it("passes picker wiring through to the input", () => {
    const onKeyDown = vi.fn();
    act(() =>
      root.render(
        <Controlled size="picker" ariaControls="list-1" ariaActiveDescendant="list-1-opt-0" onKeyDown={onKeyDown} />
      )
    );
    expect(input().getAttribute("aria-controls")).toBe("list-1");
    expect(input().getAttribute("aria-activedescendant")).toBe("list-1-opt-0");
    key(input(), "ArrowDown");
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });
});
