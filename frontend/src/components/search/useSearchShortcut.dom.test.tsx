// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SHORTCUT_ACTIONS, SHORTCUT_STORAGE_KEY } from "../../shortcuts";
import { useSearchShortcut } from "./useSearchShortcut";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

let lastHint = "";
function Page({ name, hidden = false, enabled = true }: { name: string; hidden?: boolean; enabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  lastHint = useSearchShortcut(ref, enabled);
  return (
    <div hidden={hidden}>
      <input aria-label={name} ref={ref} />
      <button type="button">{name} action</button>
    </div>
  );
}

function press(target: EventTarget, key: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function field(name: string): HTMLInputElement {
  return document.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
}

describe("useSearchShortcut", () => {
  it("is a registered, rebindable global shortcut shown as /", () => {
    const action = SHORTCUT_ACTIONS.find((entry) => entry.id === "focusSearch");
    expect(action?.label).toBe("Focus search");
    expect(action?.default.key).toBe("/");
    act(() => root.render(<Page name="Search quotations" />));
    expect(lastHint).toBe("/");
  });

  it("focuses the page's search on / and swallows the key", () => {
    act(() => root.render(<Page name="Search quotations" />));
    const event = press(document.body, "/");
    expect(document.activeElement).toBe(field("Search quotations"));
    expect(event.defaultPrevented).toBe(true);
  });

  it("never steals / from someone typing", () => {
    const other = document.createElement("textarea");
    document.body.appendChild(other);
    act(() => root.render(<Page name="Search quotations" />));
    other.focus();
    const event = press(other, "/");
    expect(document.activeElement).toBe(other);
    expect(event.defaultPrevented).toBe(false);
  });

  it("skips a kept-alive page that is hidden and a disabled hook", () => {
    act(() =>
      root.render(
        <>
          <Page name="Search drafts" hidden />
          <Page name="Search reports" enabled={false} />
          <Page name="Search archive" />
        </>
      )
    );
    press(document.body, "/");
    expect(document.activeElement).toBe(field("Search archive"));
  });

  it("does nothing behind an open modal dialog", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.appendChild(dialog);
    act(() => root.render(<Page name="Search quotations" />));
    const event = press(document.body, "/");
    expect(document.activeElement).not.toBe(field("Search quotations"));
    expect(event.defaultPrevented).toBe(false);
  });

  it("follows a rebinding", () => {
    window.localStorage.setItem(
      SHORTCUT_STORAGE_KEY,
      JSON.stringify({ focusSearch: { mod: true, ctrl: false, shift: false, alt: false, key: "k" } })
    );
    act(() => root.render(<Page name="Search quotations" />));
    press(document.body, "/");
    expect(document.activeElement).not.toBe(field("Search quotations"));
    expect(lastHint).not.toBe("/");
  });
});
