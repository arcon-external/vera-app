// @vitest-environment jsdom
// #746: Settings > Keyboard carries the row actions' two preferences: the
// list instead of the ring, and the hold duration (Quick / Normal / Relaxed).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ToastProvider } from "../toast";
import { loadRowActionSettings } from "../rowActions";
import { KeyboardCard } from "./SettingsPage";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  window.localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <ToastProvider>
        <KeyboardCard />
      </ToastProvider>
    )
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  window.localStorage.clear();
});

const control = (selector: string) => {
  const found = host.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};

describe("Settings > Keyboard: row actions", () => {
  it("lists every row shortcut in a Rows group", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <KeyboardCard />
      </ToastProvider>
    );
    for (const label of ["Move row up", "Move row down", "Add sub-item", "Add description line", "Delete row", "Row actions"]) {
      expect(html).toContain(`aria-label="Rebind ${label}.`);
    }
  });

  it("'Show row actions as a list' is a switch, saved on this device", () => {
    const toggle = control('[role="switch"][aria-label="Show row actions as a list"]');
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    act(() => toggle.click());
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(loadRowActionSettings().list).toBe(true);
  });

  it("the hold duration has three steps, Normal by default", () => {
    const group = control('[role="radiogroup"][aria-label="Hold to open"]');
    const options = Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]'));
    expect(options.map((option) => option.textContent)).toEqual([
      "Quick 300ms",
      "Normal 400ms",
      "Relaxed 550ms",
    ]);
    expect(options[1].getAttribute("aria-checked")).toBe("true");
    act(() => options[2].click());
    expect(loadRowActionSettings().hold).toBe("relaxed");
    expect(options[2].getAttribute("aria-checked")).toBe("true");
  });
});
