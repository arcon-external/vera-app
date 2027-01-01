import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { ToastProvider } from "./toast";
import {
  TUTORIAL_CUSTOMER,
  TUTORIAL_SUBJECT,
} from "./featuresTutorial/tutorialData";

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn((..._args: unknown[]): unknown => undefined),
  currentUser: vi.fn((..._args: unknown[]): unknown => undefined),
  logout: vi.fn(async (..._args: unknown[]) => {}),
  getCompany: vi.fn((..._args: unknown[]): unknown => undefined),
  getCompanyUnits: vi.fn(async (..._args: unknown[]) => [{ Value: "Lot", Label: "Lot" }]),
  getCurrencyCatalogue: vi.fn(async (..._args: unknown[]) => [
    {
      code: "IDR",
      exponent: 0,
      symbol: "Rp",
      position: "before",
      groupSep: ".",
      decimalSep: ",",
      symbolSpaced: false,
    },
  ]),
  listDrafts: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  listCustomers: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  getDraft: vi.fn((..._args: unknown[]): unknown => undefined),
  saveDraft: vi.fn(async (..._args: unknown[]) => 1),
  prepare: vi.fn(async (..._args: unknown[]) => {}),
  exportPdf: vi.fn(async (..._args: unknown[]) => {}),
  getCustomerPreview: vi.fn(async (..._args: unknown[]) => ({})),
  getInternalBreakdown: vi.fn(async (..._args: unknown[]) => ({})),
  getQuotationPreviewHTML: vi.fn(async (..._args: unknown[]) => ""),
  setDraftContext: vi.fn(async (..._args: unknown[]) => {}),
  getCompanyProfile: vi.fn(async (..._args: unknown[]) => ({})),
  getCompanyLogo: vi.fn(async (..._args: unknown[]) => ({
    LogoBase64: "",
    LogoMime: "",
    BuiltIn: true,
  })),
  getCompanyLabels: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  listClients: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  listUsers: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  listDeletionRequests: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  listEmailChangeRequests: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  myDeletionRequests: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  myEmailChangeRequests: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  version: vi.fn(async (..._args: unknown[]) => ""),
  getChangelog: vi.fn(async (..._args: unknown[]) => ""),
  checkForUpdates: vi.fn(async (..._args: unknown[]) => ({ UpdateAvailable: false })),
}));

vi.mock("@backend/backend/AuthAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/AuthAPI")>();
  return {
    ...actual,
    RestoreSession: (...args: unknown[]) => mocks.restoreSession(...args),
    CurrentUser: (...args: unknown[]) => mocks.currentUser(...args),
    Logout: (...args: unknown[]) => mocks.logout(...args),
    GetCompany: (...args: unknown[]) => mocks.getCompany(...args),
    MyDeletionRequests: (...args: unknown[]) => mocks.myDeletionRequests(...args),
    MyEmailChangeRequests: (...args: unknown[]) =>
      mocks.myEmailChangeRequests(...args),
  };
});

vi.mock("@backend/backend/AdminAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/AdminAPI")>();
  return {
    ...actual,
    GetCompanyUnits: (...args: unknown[]) => mocks.getCompanyUnits(...args),
    GetCurrencyCatalogue: (...args: unknown[]) => mocks.getCurrencyCatalogue(...args),
    GetCompanyProfile: (...args: unknown[]) => mocks.getCompanyProfile(...args),
    GetCompanyLogo: (...args: unknown[]) => mocks.getCompanyLogo(...args),
    GetCompanyLabels: (...args: unknown[]) => mocks.getCompanyLabels(...args),
    ListClients: (...args: unknown[]) => mocks.listClients(...args),
    ListUsers: (...args: unknown[]) => mocks.listUsers(...args),
    ListDeletionRequests: (...args: unknown[]) => mocks.listDeletionRequests(...args),
    ListEmailChangeRequests: (...args: unknown[]) =>
      mocks.listEmailChangeRequests(...args),
  };
});

vi.mock("@backend/backend/Quotation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/Quotation")>();
  return {
    ...actual,
    ListDrafts: (...args: unknown[]) => mocks.listDrafts(...args),
    ListCustomers: (...args: unknown[]) => mocks.listCustomers(...args),
    GetDraft: (...args: unknown[]) => mocks.getDraft(...args),
    SaveDraft: (...args: unknown[]) => mocks.saveDraft(...args),
    Prepare: (...args: unknown[]) => mocks.prepare(...args),
    Export: (...args: unknown[]) => mocks.exportPdf(...args),
    GetCustomerPreview: (...args: unknown[]) => mocks.getCustomerPreview(...args),
    GetInternalBreakdown: (...args: unknown[]) => mocks.getInternalBreakdown(...args),
    GetQuotationPreviewHTML: (...args: unknown[]) =>
      mocks.getQuotationPreviewHTML(...args),
    SetDraftContext: (...args: unknown[]) => mocks.setDraftContext(...args),
    ClearDraftContext: vi.fn(async () => {}),
    SetRevisionContext: vi.fn(async () => {}),
    SetCorrectionContext: vi.fn(async () => {}),
    ClearRevisionContext: vi.fn(async () => {}),
  };
});

vi.mock("@backend/backend/UpdateAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/UpdateAPI")>();
  return {
    ...actual,
    Version: (...args: unknown[]) => mocks.version(...args),
    GetChangelog: (...args: unknown[]) => mocks.getChangelog(...args),
    CheckForUpdates: (...args: unknown[]) => mocks.checkForUpdates(...args),
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const USER = {
  ID: 7,
  Email: "staff@example.com",
  DisplayName: "Sam Staff",
  Role: "staff",
};

const PROFILE = {
  LegalName: "PT Arcon Penta Persada",
  Address: "Jl. Test",
  Phone: "",
  Email: "",
  TaxID: "",
  Currency: "IDR",
  CanonicalUoM: "Lot",
};

const REAL_CUSTOMER = "PT. Real Customer";

let container: HTMLDivElement;
let root: Root;
let scrollToSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  window.localStorage.clear();
  for (const mock of Object.values(mocks)) mock.mockClear();
  mocks.restoreSession.mockResolvedValue(USER);
  mocks.currentUser.mockResolvedValue(USER);
  mocks.getCompany.mockResolvedValue(PROFILE);
  mocks.getCompanyProfile.mockResolvedValue(PROFILE);
  mocks.listCustomers.mockResolvedValue([
    { Code: 2, Name: REAL_CUSTOMER, PrimaryAddress: "", ID: 2, QuotationCount: 0 },
  ]);
  scrollToSpy = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  scrollToSpy.mockRestore();
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  window.localStorage.clear();
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function waitFor(ms: number): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function waitForRoute(): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < 15000) {
    await flush();
    if (document.querySelector("[data-route-loading]") === null) return;
  }
  throw new Error("route did not finish loading");
}

async function waitUntil(check: () => boolean, timeout = 15000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    await flush();
    if (check()) return;
  }
  throw new Error("condition was not met");
}

async function renderApp(): Promise<void> {
  await act(async () => {
    root.render(
      <ToastProvider>
        <App />
      </ToastProvider>
    );
  });
  await flush();
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

function buttonWithText(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
    (node) => node.textContent?.trim() === label
  );
  if (found === undefined) throw new Error(`no button reading ${label}`);
  return found;
}

async function waitForButton(label: string): Promise<HTMLButtonElement> {
  const started = Date.now();
  while (Date.now() - started < 8000) {
    const found = document.querySelector<HTMLButtonElement>(
      `button[aria-label="${label}"]`
    );
    if (found !== null) return found;
    await waitFor(100);
  }
  throw new Error(`no button labelled ${label}`);
}

async function openMenuItem(label: string): Promise<void> {
  await act(async () => {
    button("Account menu for Sam Staff").click();
  });
  await act(async () => {
    const found = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    ).find((node) => node.textContent?.trim() === label);
    if (found === undefined) throw new Error(`no menu item ${label}`);
    found.click();
  });
  await waitForRoute();
}

function input(ariaLabel: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(
    `input[aria-label="${ariaLabel}"], textarea[aria-label="${ariaLabel}"]`
  );
  if (found === null) throw new Error(`no input labelled ${ariaLabel}`);
  return found;
}

function subjectInput(): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(
    'input[placeholder="Supply and installation of electrical and mechanical systems"]'
  );
  if (found === null) throw new Error("no Subject input");
  return found;
}

function typeInto(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
): void {
  act(() => {
    const prototype =
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function practiceWorkspace(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-tutorial-practice="quotation"]');
}

function customerLabel(): string {
  return (
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Customer"]')
      ?.textContent?.trim() ?? ""
  );
}

function railText(): string {
  return (
    document.querySelector<HTMLElement>('[data-tutorial="quotation-totals"]')
      ?.textContent ?? ""
  );
}

function practiceHero(): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    '[data-testid="quotation-hero"]'
  );
  if (found === null) throw new Error("no quotation hero");
  return found;
}

function practiceHeroText(): string {
  return practiceHero().textContent ?? "";
}

function practiceHeroTotal(): string {
  const found = document.querySelector<HTMLElement>(
    '[data-testid="quotation-hero-total"]'
  );
  if (found === null) throw new Error("no quotation hero total");
  return found.textContent?.trim() ?? "";
}

function pickTaxZone(label: string): void {
  const group = document.querySelector<HTMLElement>(
    '[role="radiogroup"][aria-label="Tax zone"]'
  );
  if (group === null) throw new Error("no Tax zone radiogroup");
  const radio = Array.from(
    group.querySelectorAll<HTMLButtonElement>('[role="radio"]')
  ).find((candidate) => candidate.textContent?.trim() === label);
  if (radio === undefined) throw new Error(`no radio reading ${label}`);
  act(() => radio.click());
}

async function openQuotationTour(): Promise<void> {
  await renderApp();
  const open = await waitForButton("Open Quotation");
  await act(async () => {
    open.click();
  });
  await waitForRoute();
  await waitFor(650);
  await waitUntil(
    () =>
      practiceWorkspace() !== null &&
      document.querySelector("[data-features-tutorial]") !== null
  );
}

function tutorialStep(): string | null {
  return (
    document.querySelector<HTMLElement>("[data-features-tutorial]")?.dataset
      .featuresTutorialStep ?? null
  );
}

async function advanceTutorialTo(stepId: string): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < 25000) {
    if (tutorialStep() === stepId) return;
    const next = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Next step"]'
    );
    if (next === null) {
      throw new Error(
        `tutorial has no Next button while waiting for ${stepId} (on ${tutorialStep()})`
      );
    }
    await act(async () => {
      next.click();
    });
    await waitFor(600);
  }
  throw new Error(`tutorial never reached ${stepId} (on ${tutorialStep()})`);
}

describe("Quotation tutorial practice (issues #605, #607)", () => {
  it(
    "opens on practice values and computes totals through the real rail",
    { timeout: 20000 },
    async () => {
      await openQuotationTour();

      expect(practiceWorkspace()).not.toBeNull();
      expect(
        document.body.textContent
      ).toContain("This is a sandbox with made-up lines");
      for (const anchor of [
        "quotation-customer",
        "quotation-line-cost",
        "quotation-totals",
      ]) {
        expect(
          document.querySelectorAll(`[data-tutorial="${anchor}"]`)
        ).toHaveLength(1);
        expect(
          practiceWorkspace()?.querySelector(`[data-tutorial="${anchor}"]`)
        ).not.toBeNull();
      }
      expect(subjectInput().value).toBe(TUTORIAL_SUBJECT);
      expect(customerLabel()).toContain(TUTORIAL_CUSTOMER);
      expect(customerLabel()).not.toContain(REAL_CUSTOMER);
      expect(input("Description for line 1").value).toBe(
        "Tutorial installation service (MOCK)"
      );
      expect(input("Description for line 2").value).toBe(
        "Tutorial equipment package (MOCK)"
      );

      const rail = railText();
      expect(rail).toContain("Rp16.750.000");
      expect(rail).toContain("Rp18.662.500");
      expect(rail).toContain("Rp1.912.500");

      typeInto(input("Quantity for line 1"), "4");
      await flush();
      expect(railText()).toContain("Rp30.162.500");

      act(() => button("Skip Features Tutorial").click());
      await flush();
    }
  );

  it(
    "mounts the practice workspace even when the currency catalogue cannot resolve the profile",
    { timeout: 20000 },
    async () => {
      mocks.getCompany.mockResolvedValue({ ...PROFILE, Currency: "USD" });
      mocks.getCurrencyCatalogue.mockResolvedValue([]);
      await openQuotationTour();

      expect(practiceWorkspace()).not.toBeNull();
      expect(document.body.textContent).not.toContain("Amounts are hidden");
      expect(document.body.textContent).toContain(
        "This is a sandbox with made-up lines"
      );
      expect(railText()).toContain("Rp18.662.500");

      act(() => button("Skip Features Tutorial").click());
      await flush();
    }
  );

  it(
    "guards Save, Prepare and Export without calling a binding",
    { timeout: 20000 },
    async () => {
      await openQuotationTour();

      act(() => buttonWithText("Save draft").click());
      await flush();
      act(() => buttonWithText("Prepare").click());
      await flush();
      act(() => buttonWithText("Export PDF").click());
      await flush();

      expect(document.body.textContent).toContain(
        "Features Tutorial practice: nothing is saved to your workspace."
      );
      expect(mocks.saveDraft).not.toHaveBeenCalled();
      expect(mocks.prepare).not.toHaveBeenCalled();
      expect(mocks.exportPdf).not.toHaveBeenCalled();
      expect(mocks.getCustomerPreview).not.toHaveBeenCalled();
      expect(mocks.getInternalBreakdown).not.toHaveBeenCalled();
      expect(mocks.getQuotationPreviewHTML).not.toHaveBeenCalled();
      expect(mocks.setDraftContext).not.toHaveBeenCalled();

      act(() => button("Skip Features Tutorial").click());
      await flush();
    }
  );

  it(
    "drops practice state on leave and restores fresh practice data on replay",
    { timeout: 20000 },
    async () => {
      await openQuotationTour();
      expect(practiceWorkspace()).not.toBeNull();
      typeInto(input("Quantity for line 1"), "4");
      await flush();
      expect(input("Quantity for line 1").value).toBe("4");

      act(() => button("Back to Home").click());
      await flush();
      expect(practiceWorkspace()).toBeNull();

      await act(async () => {
        button("Open Quotation").click();
      });
      await waitForRoute();
      await waitFor(650);
      await waitUntil(
        () =>
          practiceWorkspace() !== null &&
          document.querySelector("[data-features-tutorial]") !== null
      );
      expect(practiceWorkspace()).not.toBeNull();
      expect(subjectInput().value).toBe(TUTORIAL_SUBJECT);
      expect(input("Quantity for line 1").value).toBe("2");

      act(() => button("Skip Features Tutorial").click());
      await flush();
      expect(practiceWorkspace()).toBeNull();
      expect(subjectInput().value).toBe("");
      expect(customerLabel()).toContain(REAL_CUSTOMER);
      expect(input("Description for line 1").value).toBe("");

      await openMenuItem("Quotation settings");
      act(() => button("Replay Features Tutorial").click());
      await waitForRoute();
      await waitFor(650);
      await waitUntil(
        () =>
          practiceWorkspace() !== null &&
          document.querySelector("[data-features-tutorial]") !== null
      );
      expect(practiceWorkspace()).not.toBeNull();
      expect(subjectInput().value).toBe(TUTORIAL_SUBJECT);
      expect(input("Description for line 1").value).toBe(
        "Tutorial installation service (MOCK)"
      );
      expect(input("Quantity for line 1").value).toBe("2");
      expect(mocks.saveDraft).not.toHaveBeenCalled();
      expect(mocks.prepare).not.toHaveBeenCalled();
      expect(mocks.exportPdf).not.toHaveBeenCalled();
    }
  );

  it(
    "never touches a real draft that was already in the editor",
    { timeout: 20000 },
    async () => {
      await openQuotationTour();
      act(() => button("Skip Features Tutorial").click());
      await flush();
      expect(practiceWorkspace()).toBeNull();

      typeInto(subjectInput(), "REAL DRAFT 605");
      typeInto(input("Description for line 1"), "REAL LINE 605");
      await flush();
      expect(subjectInput().value).toBe("REAL DRAFT 605");

      await openMenuItem("Quotation settings");
      act(() => button("Replay Features Tutorial").click());
      await flush();
      await waitFor(650);
      expect(practiceWorkspace()).not.toBeNull();
      expect(subjectInput().value).toBe(TUTORIAL_SUBJECT);
      expect(input("Description for line 1").value).toBe(
        "Tutorial installation service (MOCK)"
      );

      typeInto(input("Description for line 1"), "PRACTICE EDIT 605");
      typeInto(input("Quantity for line 1"), "9");
      await flush();
      expect(input("Quantity for line 1").value).toBe("9");

      act(() => button("Skip Features Tutorial").click());
      await flush();

      expect(practiceWorkspace()).toBeNull();
      expect(subjectInput().value).toBe("REAL DRAFT 605");
      expect(input("Description for line 1").value).toBe("REAL LINE 605");
      expect(input("Quantity for line 1").value).toBe("1");
      expect(customerLabel()).toContain(REAL_CUSTOMER);
      expect(mocks.saveDraft).not.toHaveBeenCalled();
      expect(mocks.prepare).not.toHaveBeenCalled();
      expect(mocks.exportPdf).not.toHaveBeenCalled();
      expect(mocks.setDraftContext).not.toHaveBeenCalled();
    }
  );

  it(
    "guards Update draft too, while a real save still reaches the binding",
    { timeout: 20000 },
    async () => {
      await openQuotationTour();
      act(() => button("Skip Features Tutorial").click());
      await flush();
      typeInto(subjectInput(), "DRAFT 605");
      await flush();
      act(() => buttonWithText("Save draft").click());
      await flush();
      expect(mocks.saveDraft).toHaveBeenCalledTimes(1);
      expect(buttonWithText("Update draft").textContent?.trim()).toBe(
        "Update draft"
      );

      await openMenuItem("Quotation settings");
      act(() => button("Replay Features Tutorial").click());
      await flush();
      await waitFor(650);
      act(() => buttonWithText("Update draft").click());
      await flush();
      expect(mocks.saveDraft).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain(
        "Features Tutorial practice: nothing is saved to your workspace."
      );

      act(() => button("Skip Features Tutorial").click());
      await flush();
      expect(buttonWithText("Update draft").textContent?.trim()).toBe(
        "Update draft"
      );
    }
  );

  it(
    "focuses the note to reveal its formatting toolbar, then focuses the subject",
    { timeout: 30000 },
    async () => {
      await openQuotationTour();
      await advanceTutorialTo("quotation-note");

      expect(
        document.querySelector('[data-tutorial="quotation-note-toolbar"]')
      ).toBeNull();
      const note = document.querySelector<HTMLElement>(
        '[data-tutorial="quotation-note"]'
      );
      if (note === null) throw new Error("no practice note");
      const noteEditor = note.querySelector<HTMLElement>('[role="textbox"]');
      if (noteEditor === null) throw new Error("no practice note editor");

      act(() => noteEditor.focus());
      await waitFor(650);
      expect(tutorialStep()).toBe("quotation-note-toolbar");
      const toolbar = document.querySelector<HTMLElement>(
        '[data-tutorial="quotation-note-toolbar"]'
      );
      expect(toolbar).not.toBeNull();
      for (const label of ["Bold", "Italic", "Bullet list"]) {
        expect(
          toolbar?.querySelector(`button[aria-label="${label}"]`)
        ).not.toBeNull();
      }
      expect(document.querySelector("[data-tutorial-beacon]")).toBeNull();

      await advanceTutorialTo("quotation-subject");
      expect(document.body.textContent).toContain("Excel");
      act(() => subjectInput().focus());
      await waitFor(650);
      expect(tutorialStep()).toBe("quotation-details");

      act(() => button("Skip Features Tutorial").click());
      await flush();
    }
  );

  it(
    "types a cost, then toggles margin and row discount and splits the line",
    { timeout: 40000 },
    async () => {
      await openQuotationTour();
      await advanceTutorialTo("quotation-line-cost");

      expect(
        document.querySelector("[data-tutorial-beacon]")?.textContent
      ).toContain("Type");

      typeInto(input("Unit price for line 1"), "7500000");
      await waitFor(700);
      expect(tutorialStep()).toBe("quotation-line-cost");
      expect(railText()).toContain("Rp24.412.500");

      await act(async () => button("Next step").click());
      await waitFor(700);
      expect(tutorialStep()).toBe("quotation-line-sell");
      expect(document.body.textContent).toContain("sell price");

      await advanceTutorialTo("quotation-line-margin");
      const margin = document.querySelector<HTMLButtonElement>(
        '[data-tutorial="quotation-line-margin"]'
      );
      if (margin === null) throw new Error("no first-line margin switch");
      expect(margin.getAttribute("aria-checked")).toBe("true");
      act(() => margin.click());
      await waitFor(650);
      expect(tutorialStep()).toBe("quotation-line-discount");
      expect(
        document
          .querySelector('[data-tutorial="quotation-line-margin"]')
          ?.getAttribute("aria-checked")
      ).toBe("false");
      expect(railText()).toContain("Rp22.162.500");

      const discount = document.querySelector<HTMLButtonElement>(
        '[data-tutorial="quotation-line-discount"]'
      );
      if (discount === null) throw new Error("no first-line discount switch");
      expect(discount.getAttribute("aria-checked")).toBe("false");
      act(() => discount.click());
      await waitFor(650);
      expect(tutorialStep()).toBe("quotation-line-split");
      expect(
        document
          .querySelector('[data-tutorial="quotation-line-discount"]')
          ?.getAttribute("aria-checked")
      ).toBe("true");
      expect(railText()).toContain("Rp20.662.500");

      const splitMenu = document.querySelector<HTMLElement>(
        '[data-tutorial="quotation-line-split"]'
      );
      if (splitMenu === null) throw new Error("no first-line row menu");
      const trigger = splitMenu.matches('button[aria-haspopup="menu"]')
        ? (splitMenu as HTMLButtonElement)
        : splitMenu.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
      if (trigger === null) throw new Error("no row menu trigger");
      act(() => trigger.click());
      await waitFor(650);
      expect(tutorialStep()).toBe("quotation-line-split");
      const split = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
      ).find((item) => item.textContent?.trim() === "Split into sub-items");
      if (split === undefined) throw new Error("no Split menu item");
      act(() => split.click());
      await waitFor(650);
      expect(tutorialStep()).toBe("quotation-line-split");
      await act(async () => button("Next step").click());
      await waitFor(700);
      expect(tutorialStep()).toBe("quotation-totals");
      const row = document.querySelector<HTMLElement>(
        '[data-tutorial="quotation-line-row"]'
      );
      expect(
        row?.querySelector('[aria-label="Description for sub-item 1 of line 1"]')
      ).not.toBeNull();
      expect(railText()).toContain("Rp7.162.500");
      expect(railText()).not.toContain("Rp20.662.500");

      act(() => button("Skip Features Tutorial").click());
      await flush();
    }
  );

  it(
    "points at Save and Export without a cue and never presses them",
    { timeout: 30000 },
    async () => {
      await openQuotationTour();
      await advanceTutorialTo("quotation-actions");

      expect(
        document.querySelector('[data-tutorial-spotlight="target"]')
      ).not.toBeNull();
      expect(document.querySelector("[data-tutorial-beacon]")).toBeNull();
      expect(mocks.saveDraft).not.toHaveBeenCalled();
      expect(mocks.prepare).not.toHaveBeenCalled();
      expect(mocks.exportPdf).not.toHaveBeenCalled();

      await act(async () => button("Next step").click());
      await waitUntil(
        () =>
          tutorialStep() === "quotation-drafts" &&
          practiceWorkspace() === null
      );
      expect(tutorialStep()).toBe("quotation-drafts");
      expect(practiceWorkspace()).toBeNull();
      expect(mocks.saveDraft).not.toHaveBeenCalled();
      expect(mocks.prepare).not.toHaveBeenCalled();
      expect(mocks.exportPdf).not.toHaveBeenCalled();
      expect(mocks.setDraftContext).not.toHaveBeenCalled();

      act(() => button("Skip Features Tutorial").click());
      await flush();
    }
  );

  describe("practice hero (issue #624)", () => {
    it(
      "mirrors the practice quotation with draft semantics and a live total",
      { timeout: 20000 },
      async () => {
        await openQuotationTour();

        const workspace = practiceWorkspace();
        if (workspace === null) throw new Error("no practice workspace");
        expect(workspace.contains(practiceHero())).toBe(true);
        const heroColumn = practiceHero().parentElement;
        const grid = heroColumn?.parentElement;
        const practiceDetails = document.querySelector(
          '[data-tutorial="quotation-details"]'
        );
        const practiceRail = document.querySelector(
          '[data-tutorial="quotation-totals"]'
        )?.parentElement;
        expect(heroColumn?.firstElementChild).toBe(practiceHero());
        expect(practiceDetails?.parentElement).toBe(heroColumn);
        expect(grid?.className).toContain(
          "lg:grid-cols-[minmax(0,1fr)_320px]"
        );
        expect(grid?.className).toContain(
          "xl:grid-cols-[minmax(0,1fr)_340px]"
        );
        expect(grid?.children[0]).toBe(heroColumn);
        expect(grid?.children[1]).toBe(practiceRail);
        expect(
          practiceRail?.contains(
            document.querySelector('[data-tutorial="quotation-totals"]')
          )
        ).toBe(true);

        const practiceBanner = Array.from(
          workspace.querySelectorAll<HTMLElement>('[role="status"]')
        ).find((node) => node.textContent?.includes("Practice quotation."));
        expect(practiceBanner?.parentElement).toBe(workspace);
        expect(grid?.parentElement).toBe(workspace);
        expect(
          practiceBanner!.compareDocumentPosition(grid!) &
            Node.DOCUMENT_POSITION_FOLLOWING
        ).not.toBe(0);

        const hero = practiceHeroText();
        expect(hero).toContain("DRAFT");
        expect(hero).toContain("New quotation");
        expect(hero).not.toContain("CURRENT REV");
        expect(hero).not.toContain("NEXT REV");

        expect(hero).toContain(TUTORIAL_CUSTOMER);
        expect(hero).not.toContain(REAL_CUSTOMER);
        expect(hero).toContain("30 days");
        expect(hero).toContain("90 days");
        expect(hero).toContain("EXW · IDR");
        expect(hero).toContain("FTZ · Goods");

        expect(practiceHeroTotal()).toBe("Rp18.662.500");
        expect(hero).not.toContain("Includes PPN");

        expect(hero).toContain(
          "Features Tutorial practice: nothing is saved to your workspace."
        );
        expect(hero).not.toContain("Save draft stores it");

        expect(
          practiceHero().querySelectorAll("input, button, select, textarea")
        ).toHaveLength(0);

        expect(workspace.className).toContain("max-w-[1280px]");
        const details = document.querySelector('[data-tutorial="quotation-details"]');
        if (details === null) throw new Error("no practice details panel");
        expect(
          practiceHero().compareDocumentPosition(details) &
            Node.DOCUMENT_POSITION_FOLLOWING
        ).not.toBe(0);

        typeInto(input("Quantity for line 1"), "4");
        await flush();
        expect(practiceHeroTotal()).toBe("Rp30.162.500");
        expect(railText()).toContain("Rp30.162.500");

        typeInto(input("Validity"), "45");
        await flush();
        expect(practiceHeroText()).toContain("45 days");

        pickTaxZone("Non-FTZ");
        await flush();
        expect(practiceHeroText()).toContain("Non-FTZ · Goods");
        expect(practiceHeroText()).toContain("Includes PPN");
        expect(practiceHeroTotal()).toBe("Rp33.480.375");

        expect(customerLabel()).toContain(TUTORIAL_CUSTOMER);
        expect(mocks.getDraft).not.toHaveBeenCalled();
        expect(mocks.saveDraft).not.toHaveBeenCalled();
        expect(mocks.prepare).not.toHaveBeenCalled();
        expect(mocks.exportPdf).not.toHaveBeenCalled();
        expect(mocks.setDraftContext).not.toHaveBeenCalled();

        act(() => button("Skip Features Tutorial").click());
        await flush();
      }
    );
  });
});
