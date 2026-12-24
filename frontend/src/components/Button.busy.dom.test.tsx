// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { QuotationCloseDialog } from "./QuotationCloseDialog";
import { PurchaseOrderConflictPrompt } from "./PurchaseOrderConflictPrompt";
import { RecoveryBanner } from "./RecoveryBanner";
import { SessionRenewBanner } from "./SessionRenewBanner";
import { Button, SaveRow } from "./ui";

// #743: the control whose own request is in flight carries aria-busy="true"
// (the cursor map shows `progress` on it); a control blocked meanwhile stays
// plainly disabled (`not-allowed`) and never carries aria-busy. One test per
// family of trigger.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

function render(element: ReactElement) {
  act(() => root.render(element));
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
    ?? Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.trim() === label
    );
  if (!found) throw new Error(`no button "${label}"`);
  return found;
}

function expectInFlight(b: HTMLButtonElement) {
  expect(b.getAttribute("aria-busy")).toBe("true");
  expect(b.disabled).toBe(true);
}

function expectBlocked(b: HTMLButtonElement) {
  expect(b.disabled).toBe(true);
  expect(b.hasAttribute("aria-busy")).toBe(false);
}

describe("busy request triggers", () => {
  it("the shared Button: busy is aria-busy + disabled; plain disabled is not busy", () => {
    render(
      <div>
        <Button busy>Saving</Button>
        <Button disabled>Blocked</Button>
        <Button>Idle</Button>
        <Button busy={false} disabled>
          Off
        </Button>
      </div>
    );
    expectInFlight(button("Saving"));
    expectBlocked(button("Blocked"));
    expect(button("Idle").disabled).toBe(false);
    expect(button("Idle").hasAttribute("aria-busy")).toBe(false);
    expectBlocked(button("Off"));
  });

  it("save row family: the save button is busy while saving", () => {
    render(<SaveRow label="Save" busyLabel="Saving…" busy state="saving" onSave={() => undefined} />);
    expectInFlight(button("Saving…"));
    render(
      <SaveRow label="Save" busyLabel="Saving…" busy={false} invalid="Fix the field" state="dirty" onSave={() => undefined} />
    );
    expectBlocked(button("Save"));
  });

  it("banner family: Restore is busy, Discard is blocked", () => {
    render(<RecoveryBanner label="2:14 PM" busy error={null} onRestore={() => undefined} onDiscard={() => undefined} />);
    expectInFlight(button("Restoring…"));
    expectBlocked(button("Discard"));
  });

  it("session banner family: Stay signed in is busy while extending", () => {
    render(<SessionRenewBanner minutesLeft={2} busy error={null} onRenew={() => undefined} />);
    expectInFlight(button("Extending…"));
  });

  it("dialog confirm family: the confirm is busy, Cancel is blocked", () => {
    render(
      <QuotationCloseDialog
        open
        isAdmin
        quotationNumber="1502260001"
        pending
        error={null}
        onCancel={() => undefined}
        onConfirm={() => undefined}
      />
    );
    expectInFlight(button("Confirm close quotation"));
    expectBlocked(button("Cancel closing the quotation"));
  });

  it("conflict prompt family: Overwrite is busy while overwriting", () => {
    render(
      <PurchaseOrderConflictPrompt
        conflict={{ CurrentState: "draft", UpdatedByName: "Ana", UpdatedAt: "", CurrentVersion: 3, UpdatedBy: 1 }}
        overwriting
        onCancel={() => undefined}
        onCorrectSaved={() => undefined}
        onOverwrite={() => undefined}
      />
    );
    expectInFlight(button("Overwrite"));
  });
});
