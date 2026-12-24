// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "./Dialog";
import { Button } from "./ui";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function key(name: string, shift = false) {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: name,
        shiftKey: shift,
        bubbles: true,
        cancelable: true,
      })
    );
  });
}

function Harness({
  onCancel = () => undefined,
  dismissible = true,
  role,
}: {
  onCancel?: () => void;
  dismissible?: boolean;
  role?: "dialog" | "alertdialog";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button id="opener" onClick={() => setOpen(true)}>
        Open
      </button>
      {open ? (
        <Dialog
          role={role}
          title="Discard it?"
          description="This cannot be undone."
          dismissible={dismissible}
          onCancel={() => {
            onCancel();
            setOpen(false);
          }}
          actions={
            <>
              <Button data-autofocus>Keep</Button>
              <Button variant="dangerSolid">Discard</Button>
            </>
          }
        >
          <input aria-label="Reason" />
        </Dialog>
      ) : null}
    </>
  );
}

function open() {
  const opener = document.getElementById("opener") as HTMLButtonElement;
  act(() => opener.focus());
  act(() => opener.click());
  return opener;
}

describe("Dialog shell (#731)", () => {
  it("is an alertdialog named by its title and described by its description", () => {
    act(() => root.render(<Harness />));
    open();
    const panel = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(panel.getAttribute("aria-modal")).toBe("true");
    const name = document.getElementById(panel.getAttribute("aria-labelledby")!);
    expect(name?.textContent).toBe("Discard it?");
    const desc = document.getElementById(panel.getAttribute("aria-describedby")!);
    expect(desc?.textContent).toBe("This cannot be undone.");
  });

  it("uses role=dialog when asked", () => {
    act(() => root.render(<Harness role="dialog" />));
    open();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it("focuses the marked safe action first, not the first control in the body", () => {
    act(() => root.render(<Harness />));
    open();
    expect(document.activeElement?.textContent).toBe("Keep");
  });

  it("puts Cancel left of the primary and right-aligns the footer", () => {
    act(() => root.render(<Harness />));
    open();
    const buttons = Array.from(document.querySelectorAll("button")).filter(
      (b) => b.id !== "opener"
    );
    expect(buttons.map((b) => b.textContent)).toEqual(["Keep", "Discard"]);
    expect(buttons[0].parentElement?.className).toContain("sm:justify-end");
  });

  it("Escape cancels once and swallows the key before app shortcuts", () => {
    const onCancel = vi.fn();
    const appShortcut = vi.fn();
    document.addEventListener("keydown", appShortcut);
    act(() => root.render(<Harness onCancel={onCancel} />));
    open();
    key("Escape");
    document.removeEventListener("keydown", appShortcut);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(appShortcut).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it("Escape does nothing while not dismissible", () => {
    const onCancel = vi.fn();
    act(() => root.render(<Harness onCancel={onCancel} dismissible={false} />));
    open();
    key("Escape");
    expect(onCancel).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  });

  it("traps Tab and Shift+Tab inside the panel", () => {
    act(() => root.render(<Harness />));
    open();
    const panel = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    const controls = Array.from(panel.querySelectorAll<HTMLElement>("button, input"));
    const first = controls[0];
    const last = controls[controls.length - 1];
    act(() => last.focus());
    key("Tab");
    expect(document.activeElement).toBe(first);
    key("Tab", true);
    expect(document.activeElement).toBe(last);
  });

  it("restores focus to the opener on close", () => {
    act(() => root.render(<Harness />));
    const opener = open();
    key("Escape");
    expect(document.activeElement).toBe(opener);
  });

  it("does not close on a backdrop click unless asked", () => {
    const onCancel = vi.fn();
    act(() => root.render(<Harness onCancel={onCancel} />));
    open();
    const scrim = document.querySelector<HTMLElement>('[role="presentation"]')!;
    act(() => scrim.click());
    expect(onCancel).not.toHaveBeenCalled();
  });
});
