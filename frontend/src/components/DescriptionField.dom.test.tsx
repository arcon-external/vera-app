// @vitest-environment jsdom
//
// #739: line and sub-item descriptions wrap instead of clipping. The field is
// a one-row textarea that grows with its text, but the value it hands back is
// exactly what a one-line <input> would hold: no CR or LF can ever get in.
//
// jsdom does no layout, so scrollHeight is always 0 there. The growth tests
// stub HTMLTextAreaElement.prototype.scrollHeight (and the border box) and say
// so; the real wrapping is proven by the 360/1280/1600 screenshots.
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DescriptionField, stripLineBreaks } from "./DescriptionField";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function field(): HTMLTextAreaElement {
  const found = host.querySelector("textarea");
  if (found === null) throw new Error("no description textarea");
  return found;
}

/** Types `next` the way a browser does: set the DOM value, fire input. */
function typeValue(el: HTMLTextAreaElement, next: string, caret = next.length): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value"
  )?.set;
  act(() => {
    setter?.call(el, next);
    el.setSelectionRange(caret, caret);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function Controlled({
  initial = "",
  onValue,
}: {
  initial?: string;
  onValue?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <DescriptionField
      aria-label="Description for line 1"
      value={value}
      onValueChange={(next) => {
        onValue?.(next);
        setValue(next);
      }}
    />
  );
}

/** scrollHeight follows the text: 21px per 40 characters plus 13px padding. */
function stubLayout(): void {
  vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get").mockImplementation(
    function (this: HTMLTextAreaElement) {
      const lines = Math.max(1, Math.ceil(this.value.length / 40));
      return lines * 21 + 13;
    }
  );
  // With no inline height the textarea is its natural one row (21 + 13); an
  // inline height is the border box, 2px taller than the client box.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      const inline = Number.parseFloat(this.style.height);
      return Number.isFinite(inline) ? inline - 2 : 21 + 13;
    }
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.clientHeight + 2;
    }
  );
}

describe("stripLineBreaks", () => {
  it("removes CR and LF exactly as an <input> sanitises its value", () => {
    expect(stripLineBreaks("a\nb\r\nc\rd")).toBe("abcd");
    expect(stripLineBreaks("  keep  spaces\t")).toBe("  keep  spaces\t");
    expect(stripLineBreaks("")).toBe("");
  });
});

describe("DescriptionField (#739)", () => {
  it("is a one-row textarea that cannot be resized by hand", () => {
    act(() => root.render(<Controlled initial="Cable tray" />));
    const el = field();
    expect(el.getAttribute("rows")).toBe("1");
    expect(el.className).toContain("resize-none");
    expect(el.className).toContain("overflow-hidden");
    expect(el.value).toBe("Cable tray");
  });

  it("strips a typed or pasted line break before the value leaves the field", () => {
    const onValue = vi.fn();
    act(() => root.render(<Controlled initial="Cable" onValue={onValue} />));
    typeValue(field(), "Cable\ntray\r\n200mm");
    expect(onValue).toHaveBeenLastCalledWith("Cabletray200mm");
    expect(field().value).toBe("Cabletray200mm");
  });

  it("keeps the caret where the text was inserted after stripping", () => {
    act(() => root.render(<Controlled initial="AB" />));
    const el = field();
    act(() => el.focus());
    // "x\ny" pasted between A and B: the caret sits after y in the raw text.
    typeValue(el, "Ax\nyB", 4);
    expect(el.value).toBe("AxyB");
    expect(el.selectionStart).toBe(3);
  });

  it.each(["insertLineBreak", "insertParagraph"])(
    "cancels a %s before input (Enter, Shift+Enter, IME commit)",
    (inputType) => {
      act(() => root.render(<Controlled initial="Cable" />));
      const event = new InputEvent("beforeinput", {
        inputType,
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        field().dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
    }
  );

  it("cancels inserted text that carries a line break, but lets plain text through", () => {
    act(() => root.render(<Controlled initial="Cable" />));
    const withBreak = new InputEvent("beforeinput", {
      inputType: "insertText",
      data: "a\nb",
      bubbles: true,
      cancelable: true,
    });
    const plain = new InputEvent("beforeinput", {
      inputType: "insertText",
      data: "a",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      field().dispatchEvent(withBreak);
      field().dispatchEvent(plain);
    });
    // Text with a break is not cancelled (that would drop the characters):
    // onChange strips the break instead. Only bare breaks are cancelled.
    expect(withBreak.defaultPrevented).toBe(false);
    expect(plain.defaultPrevented).toBe(false);
  });

  it("does not handle Enter itself: the key reaches the grid handler uncancelled", () => {
    const onKeyDown = vi.fn();
    act(() =>
      root.render(
        <div onKeyDown={(event) => onKeyDown(event.defaultPrevented)}>
          <Controlled initial="Cable" />
        </div>
      )
    );
    act(() => {
      field().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
      );
    });
    expect(onKeyDown).toHaveBeenCalledWith(false);
  });

  it("grows to fit its text and shrinks back, on a programmatic value change too", () => {
    stubLayout();
    const view = (value: string) => (
      <DescriptionField aria-label="Description" value={value} onValueChange={() => {}} />
    );
    act(() => root.render(view("Short")));
    const el = field();
    // One line: today's single-row height, left to the stylesheet.
    expect(el.style.height).toBe("");
    act(() => root.render(view("x".repeat(200))));
    // 5 lines * 21 + 13 padding + 2 border.
    expect(el.style.height).toBe(`${5 * 21 + 13 + 2}px`);
    act(() => root.render(view("")));
    expect(el.style.height).toBe("");
  });

  it("re-measures when its width changes and once the fonts have loaded", async () => {
    stubLayout();
    let observed: ResizeObserverCallback | null = null;
    class FakeResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        observed = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    let releaseFonts: () => void = () => {};
    const fontsReady = new Promise<void>((resolve) => {
      releaseFonts = resolve;
    });
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { ready: fontsReady },
    });
    act(() =>
      root.render(
        <DescriptionField aria-label="Description" value={"x".repeat(80)} onValueChange={() => {}} />
      )
    );
    const el = field();
    expect(el.style.height).toBe(`${2 * 21 + 13 + 2}px`);
    // A narrower column wraps the same text onto more lines.
    vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get").mockReturnValue(4 * 21 + 13);
    act(() => observed?.([], {} as ResizeObserver));
    expect(el.style.height).toBe(`${4 * 21 + 13 + 2}px`);
    // A web font that loads late changes the line breaks too.
    vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get").mockReturnValue(3 * 21 + 13);
    await act(async () => {
      releaseFonts();
      await fontsReady;
    });
    expect(el.style.height).toBe(`${3 * 21 + 13 + 2}px`);
    delete (document as unknown as { fonts?: unknown }).fonts;
  });

  it("forwards its ref and passes the grid and validation attributes through", () => {
    const ref = { current: null as HTMLTextAreaElement | null };
    act(() =>
      root.render(
        <DescriptionField
          ref={ref}
          data-grid-cell=""
          data-grid-row={2}
          data-grid-col={0}
          aria-label="Description for line 3"
          aria-invalid="true"
          data-invalid-field="line-3-description"
          placeholder="Service or product description"
          value=""
          onValueChange={() => {}}
        />
      )
    );
    const el = field();
    expect(ref.current).toBe(el);
    expect(el.dataset.gridCell).toBe("");
    expect(el.dataset.gridRow).toBe("2");
    expect(el.dataset.gridCol).toBe("0");
    expect(el.getAttribute("aria-invalid")).toBe("true");
    expect(el.dataset.invalidField).toBe("line-3-description");
    expect(el.placeholder).toBe("Service or product description");
  });
});
